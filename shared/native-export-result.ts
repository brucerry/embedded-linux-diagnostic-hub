export const savedWithCleanupWarning = 'saved-with-cleanup-warning' as const;
export type NativeExportResult = boolean | typeof savedWithCleanupWarning;
export const savedWithCleanupWarningText =
    'Export saved, but a temporary copy could not be removed.';
