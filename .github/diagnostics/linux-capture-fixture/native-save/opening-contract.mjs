import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const candidate='00e61d84ff7364a40f9d7c598736f0c3f4820d0b821354d5c4ed1e05d912ba30';
const start='        return (captureHostPromise ??= NativeCaptureHost.open(';
const tail=`        ).catch((error) => {
            captureHostPromise = undefined;
            throw error;
        }));
    };
    let nativeExportRouter:`;
const wrapped='        return (captureHostPromise ??= __memoryCaptureOpening.run(() => NativeCaptureHost.open(';
export function observeOpening(source){
  assert.equal(createHash('sha256').update(source).digest('hex'),candidate,'Wrong candidate preimage');
  assert.equal(source.split(start).length,2,'Open boundary not unique');
  assert.equal(source.split(tail).length,2,'Rejection and retry boundary not unique');
  return source.replace(start,wrapped).replace(tail,tail.replace(').catch',')).catch'));
}
