/** Diagnostic-only observation: no runtime, artifact, or release admission is implied. */
export function assertNativeExportCustodyRetired(input: {
    readRouter(): unknown;
    readHost(): unknown;
    readPendingWrites(): unknown;
    captureSeen: boolean;
}) {
    const router = input.readRouter();
    const host = input.readHost();
    const pending = input.readPendingWrites();
    if (router !== 'idle') throw Error('Native export router retirement not verified.');
    if (host !== 'idle' && !(host === 'not-opened' && input.captureSeen === false))
        throw Error('Native export host retirement not verified.');
    if (pending !== 0) throw Error('Native export write retirement not verified.');
}
