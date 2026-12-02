import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';

const sameStat=s=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs];
function readProcIdentity(dir) {
    const f=fs.openSync(dir+'/stat',constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    try {
        const buf=Buffer.alloc(4097);
        const bytesRead=fs.readSync(f,buf,0,buf.length,0);
        assert.ok(bytesRead>0 && bytesRead<buf.length);
        const raw=buf.subarray(0,bytesRead).toString('ascii');
        const cut=raw.lastIndexOf(') ');
        assert.ok(cut>0);
        const fields=raw.slice(cut+2).trim().split(/\s+/);
        assert.ok(fields.length>=20 && !['Z','X','x'].includes(fields[0]));
        assert.match(fields[1],/^[1-9][0-9]*$/);
        assert.match(fields[19],/^[1-9][0-9]*$/);
        return {parent: Number(fields[1]), start: fields[19]};
    } finally { fs.closeSync(f); }
}

/** Only observes a local direct child whose PID came from the owned spawn event. */
export function observeGatewayKernelExecutable(pid, selectedPath, expectedSHA256) {
    assert.equal(process.platform,'linux');
    assert.ok(Number.isSafeInteger(pid)&&pid>1);
    assert.ok(path.posix.isAbsolute(selectedPath));
    assert.match(expectedSHA256,/^[a-f0-9]{64}$/);
    assert.equal(fs.realpathSync(selectedPath),selectedPath);
    const dir=fs.openSync('/proc/'+pid,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
    try {
        const root='/proc/self/fd/'+dir;
        const before=readProcIdentity(root);
        assert.equal(before.parent,process.pid);
        assert.equal(fs.readlinkSync(root+'/exe'),selectedPath);
        const exe=fs.openSync(root+'/exe',constants.O_RDONLY|constants.O_NONBLOCK);
        try {
            const initial=fs.fstatSync(exe,{bigint:true});
            assert.ok(initial.isFile()&&initial.size>0n&&initial.size<=160n*1024n**2n);
            const hash=createHash('sha256'), buffer=Buffer.alloc(1024**2);
            let total=0;
            while(total<Number(initial.size)) {
                const bytesRead=fs.readSync(exe,buffer,0,Math.min(buffer.length,Number(initial.size)-total),total);
                assert.ok(bytesRead>0 && bytesRead<=buffer.length);
                hash.update(buffer.subarray(0,bytesRead));
                total+=bytesRead;
            }
            assert.equal(hash.digest('hex'),expectedSHA256);
            assert.deepEqual(sameStat(fs.fstatSync(exe,{bigint:true})),sameStat(initial));
            assert.deepEqual(sameStat(fs.statSync(root+'/exe',{bigint:true})),sameStat(initial));
            assert.deepEqual(readProcIdentity(root),before);
            assert.equal(fs.readlinkSync(root+'/exe'),selectedPath);
            return {kind:'live-gateway-kernel-executable-observation', executableSHA256:expectedSHA256,
                pid,start:before.start,loadedCodeObserved:false,descendantRetirementObserved:false,
                releaseAcceptance:false};
        } finally { fs.closeSync(exe); }
    } finally { fs.closeSync(dir); }
}
