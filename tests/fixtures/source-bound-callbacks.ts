import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Test-only bindings to the reviewed formatted production bytes. This is not runtime evidence.
export const callbackSourceCommit = 'ef3b0b82f77152ad3bbadfa5b7c5fabffde6d008';
export const callbackSourcePins: Readonly<Record<string, string>> = Object.freeze({
    'src/features/serial/SerialPage.tsx':
        '827a50016dee4ddba1bb1e8b9c61363a0fba1b37eba6ff511eb9d31a0309ee60',
    'src/features/automation/AutomationPage.tsx':
        '1335540bfda338bc62898143aebc236b0cbba35233bbbd6fdfd58d68eca295c1',
    'src/hooks/useDeviceClock.ts':
        '012a51e6ea44c36c771c0e4c7f4d78da21435c56a6902f98b2b9723ba9f67e30',
    'src/features/automation/capture/use-console-results.ts':
        'e0df15207455d14c62e7858be28b379c99e5eb44db9b86f8c5e3c8400a3a554f',
    // 2b2837c adds termination details below the existing, unchanged callback spans.
    'src/features/automation/capture/StoredSerialResults.tsx':
        'd0f30edb2a8e2c93d2cd2441526f074c6ddba13fa431ae732f277fab601c2b74',
});
export function assertCallbackSource(file: string, source: string): void {
    assert.ok(Object.hasOwn(callbackSourcePins, file), 'Unsupported callback source binding.');
    assert.equal(
        createHash('sha256').update(source).digest('hex'),
        callbackSourcePins[file],
        'Callback source preimage changed; review before rebinding.',
    );
}
