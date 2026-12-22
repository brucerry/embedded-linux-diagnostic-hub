import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {bindMeasuredOutputRetirement} from './native-measured-output-retirement';
import {createNativeSelectedExportPort} from './native-selected-port.ts';
import {bindNativeExportOutput} from './native-selected-witness.mjs';

type Session = Parameters<typeof createNativeSelectedExportPort>[0];
type Port = ReturnType<typeof createNativeSelectedExportPort>;

/** Native-main test fixture only. Never expose a pathname through renderer IPC. */
export async function createPrivateFaultDestination(root: string, session: Session,
    readCurrentSession: () => Session, readCurrentRetirement: () => Parameters<Port['retire']>[0]) {
    const assertCurrent = () => {
        const active = readCurrentSession();
        assert.equal(active.owner, session.owner);
        assert.equal(active.profile, session.profile);
        assert.equal(active.frame, session.frame);
    };
    assertCurrent();
    assert.equal(await fs.realpath(root),root);
    const base = await fs.lstat(root);
    assert.ok(base.isDirectory() && !base.isSymbolicLink() && (base.mode & 0o777) === 0o700);
    assert.equal(base.uid,process.getuid?.());
    const privateOutput = await fs.mkdtemp(path.join(root,'fault-export-'));
    const target = path.join(privateOutput,'report.json');
    const sentinel = Buffer.from('original fixture report');
    await fs.writeFile(target,sentinel,{flag:'wx',mode:0o600});
    const witness = await bindNativeExportOutput(privateOutput,sentinel);
    const removal=await bindMeasuredOutputRetirement({
        root:privateOutput,file:target,bytes:sentinel.length,
        sha256:createHash('sha256').update(sentinel).digest('hex'),
    });
    const pinnedBase=[base.dev,base.ino,base.uid,base.mode];
    const pinnedDir=await fs.lstat(privateOutput,{bigint:true});
    const checkPrivateDirectory=async()=>{
        assert.equal(await fs.realpath(root),root);
        const currentBase=await fs.lstat(root);
        assert.deepEqual([currentBase.dev,currentBase.ino,currentBase.uid,currentBase.mode],pinnedBase);
        const currentDir=await fs.lstat(privateOutput,{bigint:true});
        assert.deepEqual([currentDir.dev,currentDir.ino,currentDir.uid,currentDir.mode],
            [pinnedDir.dev,pinnedDir.ino,pinnedDir.uid,pinnedDir.mode]);
    };
    assertCurrent();
    const port = createNativeSelectedExportPort(session);
    let checking = false;
    let poisoned = false;
    const usable = () => assert.ok(!checking && !poisoned && !removed,'Fault destination is unavailable.');
    async function guarded<T>(body: () => Promise<T>) {
        usable();
        checking = true;
        try { return await body(); }
        catch (cause) { poisoned = true; throw cause; }
        finally { checking = false; }
    }
    let retired = false;
    let removed = false;
    return Object.freeze({
        verifyRetiredSentinel() {
            return guarded(async () => {
                assert.ok(retired);
                assertCurrent();
                await witness.unchanged();
                assertCurrent();
            });
        },
        removeRetiredSentinel() {
            return guarded(async()=>{
                assert.ok(retired);
                assertCurrent();
                await checkPrivateDirectory();
                assert.deepEqual(await fs.readdir(privateOutput),['report.json']);
                const before=readCurrentRetirement();
                assert.deepEqual([before.router,before.registry,before.ownedReaders,before.ownedWriters],
                    ['idle','idle',0,0]);
                await witness.unchanged();
                const result=await removal.retire(async()=>{
                    assertCurrent();
                    assert.deepEqual(readCurrentRetirement(),before);
                    await checkPrivateDirectory();
                });
                assertCurrent();
                assert.deepEqual(readCurrentRetirement(),before);
                await checkPrivateDirectory();
                assert.deepEqual(await fs.readdir(privateOutput),[]);
                await fs.rmdir(privateOutput);
                await assert.rejects(fs.lstat(privateOutput),{code:'ENOENT'});
                removed=true;
                return result;
            });
        },
        arm(ids: readonly string[]) { usable(); assertCurrent(); port.arm(ids); },
        observeRequest(request: Parameters<Port['observeRequest']>[0]) {
            usable(); assertCurrent(); port.observeRequest(request);
        },
        destination(caller: Session, id: number) {
            return guarded(async () => {
                assertCurrent();
                port.acknowledgeTestDestination(caller,id);
                await witness.unchanged();
                assertCurrent();
                return target;
            });
        },
        retire() {
            return guarded(async () => {
                assertCurrent();
                const before = readCurrentRetirement();
                await witness.unchanged();
                assertCurrent();
                const after = readCurrentRetirement();
                assert.deepEqual(after,before);
                port.retire(after);
                retired = true;
            });
        },
    });
}
