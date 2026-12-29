import type { ProcessMetric } from 'electron';

const windowsBirthPrefix = 'windows-utc-microseconds:';

export function windowsSetupSelfOwner(
    metrics: readonly Pick<ProcessMetric, 'pid' | 'type' | 'creationTime'>[],
    pid: number,
    executable: string,
) {
    const matching = metrics.filter((metric) => metric.pid === pid);
    if (matching.length !== 1 || matching[0].type !== 'Browser')
        throw Error('Cannot attest setup process.');

    // Chromium exposes the Windows process creation time in fractional milliseconds.
    const milliseconds = matching[0].creationTime;
    const microseconds = Math.round(milliseconds * 1000);
    if (
        !Number.isSafeInteger(microseconds) ||
        microseconds <= 0 ||
        microseconds / 1000 !== milliseconds
    )
        throw Error('Cannot attest setup process creation time.');

    return { pid, executable, createdAt: windowsBirthPrefix + microseconds };
}

export function matchesWindowsSetupOwnerCreation(recorded: string, observed: string) {
    if (!recorded.startsWith(windowsBirthPrefix)) return observed === recorded;

    const value = recorded.slice(windowsBirthPrefix.length);
    const expected = Number(value);
    const birth = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\.(\d{7})Z$/.exec(observed);
    if (!/^[1-9]\d{0,15}$/.test(value) || !Number.isSafeInteger(expected) || !birth)
        throw Error('Cannot verify Windows setup owner creation time.');

    const seconds = Date.parse(birth[1] + 'Z');
    const microseconds = seconds * 1000 + Number(birth[2].slice(0, 6));
    if (
        !Number.isSafeInteger(microseconds) ||
        microseconds <= 0 ||
        new Date(seconds).toISOString().slice(0, 19) !== birth[1]
    )
        throw Error('Cannot verify Windows setup owner creation time.');

    // PowerShell retains the final FILETIME digit, which Chromium truncates.
    return microseconds === expected;
}
