export interface OwnedCaptureExport {
    cancel(): Promise<unknown>;
}

/** Late replies from a retired export cannot change the active export's status. */
export async function cancelOwnedCaptureExport(
    current: () => OwnedCaptureExport | null,
    report: (error: unknown) => void,
) {
    const owner = current();
    if (!owner) return;
    try {
        await owner.cancel();
    } catch (error) {
        if (current() === owner) report(error);
    }
}
