import path from 'node:path';

export function parseLinuxPackageVerificationMode(args) {
    const [directory = 'release', ...options] = args;
    if (
        typeof directory !== 'string' ||
        !directory ||
        directory.startsWith('-') ||
        options.length > 1 ||
        (options.length === 1 && options[0] !== '--folder-only-diagnostic')
    ) {
        throw Error('Usage: verify-linux-package.mjs [directory [--folder-only-diagnostic]]');
    }
    const folderOnly = options.length === 1;
    return Object.freeze({
        directory: path.resolve(directory),
        verifyAppImage: !folderOnly,
        finalPhase: folderOnly ? 'folder_diagnostic_complete' : 'complete',
    });
}
