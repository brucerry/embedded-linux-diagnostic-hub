import path from 'node:path';
import { parseIdentityProbe } from './identity-protocol.mjs';

const refused = () => Error('Native busy control incomplete.');
const plain = (value) =>
    typeof value === 'string' && /^[a-z]:\\[^\\]/i.test(value) &&
    !/[\x00-\x1f\x7f"<>|?*]/.test(value) && !value.slice(2).includes(':') &&
    value === path.win32.normalize(value) &&
    value.slice(3).split('\\').every((part) => part && !/[. ]$/.test(part)) &&
    path.win32.basename(value).toLowerCase() === 'diagnostic hub.exe';
const time = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7}Z$/.test(value) ||
        value <= '1601-01-01T00:00:00.0000000Z') return false;
    const millis = value.slice(0,23) + 'Z';
    const clock = new Date(millis);
    return Number.isFinite(clock.getTime()) && clock.toISOString() === millis;
};

export function parseBusyControls(packet, expected, positive, negative) {
    if (!packet || packet.status !== 0 || typeof packet.stdout !== 'string' || packet.stdout.length > 131200 ||
        !expected || !Number.isInteger(expected.pid) || expected.pid < 1 || expected.pid > 0x7fffffff ||
        !time(expected.createdAt) || !plain(positive) || !plain(negative) || !plain(expected.executable) ||
        expected.executable.toLowerCase() !== positive.toLowerCase() ||
        positive.toLowerCase() === negative.toLowerCase()) throw refused();
    const lines = packet.stdout.replaceAll('\r\n','\n').split('\n');
    if (lines.shift() !== 'HUBPB1' || lines.pop() !== '' || lines.length < 1 || lines.length > 16)
        throw refused();
    let lastPid = 0, selfObserved = false;
    for (const line of lines) {
        const m = /^HUBPI1 LIVE ([1-9][0-9]{0,9}) /.exec(line);
        if (!m) throw refused();
        const pid = Number(m[1]);
        if (pid <= lastPid || pid > 0x7fffffff) throw refused();
        lastPid = pid;
        const item = parseIdentityProbe({ status:0, stdout:line+'\n' }, pid);
        if (item.state !== 'live' || !item.identity || !time(item.identity.createdAt) ||
            !plain(item.identity.executable) ||
            item.identity.executable.toLowerCase() === negative.toLowerCase()) throw refused();
        if (pid === expected.pid) {
            if (item.identity.executable.toLowerCase() !== positive.toLowerCase() ||
                item.identity.createdAt !== expected.createdAt) throw refused();
            selfObserved = true;
        }
    }
    if (!selfObserved) throw refused();
    return Object.freeze({ positiveObserved:true, negativeUnseen:true, releaseAcceptance:false });
}
