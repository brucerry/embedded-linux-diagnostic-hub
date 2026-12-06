import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Test-only bindings to the reviewed formatted production bytes. This is not runtime evidence.
export const callbackSourceCommit = 'ef3b0b82f77152ad3bbadfa5b7c5fabffde6d008';
export const callbackSourcePins: Readonly<Record<string, string>> = Object.freeze({
    'src/features/serial/SerialPage.tsx':
        '827a50016dee4ddba1bb1e8b9c61363a0fba1b37eba6ff511eb9d31a0309ee60',
    'src/features/automation/AutomationPage.tsx':
        '53c4e9f4d6348698e09ffad6a151aa87a1408d2c58207a6833b634223cae36e2',
    'src/hooks/useDeviceClock.ts':
        '012a51e6ea44c36c771c0e4c7f4d78da21435c56a6902f98b2b9723ba9f67e30',
    'src/features/automation/capture/use-console-results.ts':
        'a2ec05dc215d85d07ed8958a46c2d2e186c32fcf32e112d21af6d02a664d7d18',
    'src/features/automation/capture/StoredSerialResults.tsx':
        'bd5f11240ee19ab1f40e978d9e15303a0fc3e7a7777fcecd62d42861243476c3',
});
export function assertCallbackSource(file: string, source: string): void {
    assert.ok(Object.hasOwn(callbackSourcePins, file), 'Unsupported callback source binding.');
    assert.equal(
        createHash('sha256').update(source).digest('hex'),
        callbackSourcePins[file],
        'Callback source preimage changed; review before rebinding.',
    );
}
