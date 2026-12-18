import { physicalFS } from './physical-fs.ts';
import path from 'node:path';

const { lstat, realpath } = physicalFS.promises;

/** Recognize only a read-only refusal, never a managed install or mutation authority. */
export async function isUnmanagedPortableUpdate(
    action: string,
    home: string,
    root: string,
    uid: number,
    metadataNames: readonly string[],
    maintenanceRoot: string,
): Promise<boolean> {
    const below = (base: string, item: string) => item.startsWith(base + '/');
    const plain = (item: string) => path.isAbsolute(item) && path.normalize(item) === item;
    if (
        action !== 'update' ||
        uid <= 0 ||
        !plain(home) ||
        !plain(root) ||
        !below(home, root) ||
        path.dirname(maintenanceRoot) !== path.dirname(root)
    )
        return false;
    const absent = async (item: string) => {
        try {
            await lstat(item);
            return false;
        } catch (error) {
            return (error as NodeJS.ErrnoException).code === 'ENOENT';
        }
    };
    const forbidden = [
        ...metadataNames.map((name) => path.join(root, name)),
        maintenanceRoot,
        maintenanceRoot + '-uninstall',
    ];
    try {
        if ((await realpath(home)) !== home || (await realpath(root)) !== root) return false;
        const before = await lstat(root);
        if (!before.isDirectory() || before.uid !== uid || before.mode & 0o7022) return false;
        for (const relative of ['AppRun', 'diagnostic-hub', 'resources/app.asar']) {
            const item = path.join(root, relative);
            const found = await lstat(item);
            if (!found.isFile() || found.uid !== uid || (await realpath(item)) !== item)
                return false;
        }
        for (const item of forbidden) if (!(await absent(item))) return false;
        const after = await lstat(root);
        return (
            after.isDirectory() &&
            before.dev === after.dev &&
            before.ino === after.ino &&
            before.uid === after.uid &&
            before.mode === after.mode &&
            before.ctimeMs === after.ctimeMs
        );
    } catch {
        return false;
    }
}
