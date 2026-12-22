export function bindNativeExportOutput(
    directory: string,
    initialBytes: Buffer,
): Promise<Readonly<{ unchanged(): Promise<boolean> }>>;
