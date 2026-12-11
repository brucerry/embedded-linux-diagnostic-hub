import assert from 'node:assert/strict';
import {createProductTarget} from './prefix-target.ts';

const original='hub-fixture-saved-prefix-loss', recovery=original+'-rearm';
export async function createPrivateUiTarget() {
    const target=await createProductTarget({clients:new Set(),channels:new Set(),pumps:new Set()});
    const {host,port,fingerprint}=target.descriptor;
    assert.equal(host,'127.0.0.1');
    assert.match(fingerprint,/^SHA256:[A-Za-z0-9+/]{43}=?$/);
    let closing: Promise<void>|undefined;
    return Object.freeze({
        // This fixture adapter exposes only the two fields used by desktop UI checks.
        descriptor:Object.freeze({options:Object.freeze({host,port,expectedFingerprint:fingerprint,
            auth:'password' as const,username:'engineer',password:'device-test-password'})}),
        async control(input:Parameters<typeof target.control>[0]){
            assert.ok(!closing);
            if(input.action==='program'){
                const {program}=input;
                assert.ok(program.command===original||program.command===recovery);
                assert.equal(program.stdoutBytes,64);
                assert.equal(program.stderrBytes,32);
                assert.deepEqual(Object.keys(program).sort(),['command','stderrBytes','stdoutBytes']);
            }else assert.ok(input.action==='snapshot'||input.action==='disconnect-clients');
            return target.control(input);
        },
        close(){
            return closing??=(async()=>{
                target.beforeStop();
                target.control({action:'disconnect-clients'});
                await new Promise<void>((resolve,reject)=>target.server.close(error=>error?reject(error):resolve()));
                assert.ok(Object.values(target.snapshot().owners).every(count=>count===0));
            })();
        },
    });
}
