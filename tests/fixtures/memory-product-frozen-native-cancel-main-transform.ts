import { createHash } from 'node:crypto';
import { checkFrozenNativeCancelSource } from './memory-product-frozen-native-cancel-source';

const anchor = [
    '                (host, request) => {',
    '                    assertNotQuitting();',
    '                    return host.dispatch(request);',
    '                },',
].join('\n');
const replacement = [
    '                (host, request) => {',
    '                    assertNotQuitting();',
    '                    try {',
    '                        if (nativeExportRouter && captureHostPromise)',
    '                            __hubFrozenMainAttachment.observeTrustedHost({',
    '                                router: nativeExportRouter, pending: captureHostPromise, host,',
    "                                profile: app.getPath('userData'), ownsProfile, idle: quit.phase === 'idle',",
    '                            });',
    '                    } catch {}',
    '                    const original = host.dispatch(request);',
    '                    try { __hubLocalCancel.afterCatalog(request, original); } catch {}',
    '                    return original;',
    '                },',
].join('\n');
const prefix =
    "import { frozenNativeMainAttachment as __hubFrozenMainAttachment } from '../tests/fixtures/memory-product-frozen-native-cancel-main-attach';\n" +
    "import { prepareFrozenLocalCancelOrchestration as __hubPrepareLocalCancel } from '../tests/fixtures/memory-product-frozen-native-cancel-local-orchestration';\n" +
    "import { frozenLocalCancelBuildPlan as __hubLocalPlan } from '../tests/fixtures/memory-product-frozen-native-cancel-local-plan';\n";

const observationAnchors = [
    [
        '    let nativeExportRouter: ReturnType<typeof createNativeExportRouter> | undefined;',
        [
            '    let nativeExportRouter: ReturnType<typeof createNativeExportRouter> | undefined;',
            '    const __hubLocalCancel = __hubPrepareLocalCancel(__hubFrozenMainAttachment, __hubLocalPlan, () => {',
            '        if (!ownsProfile || quit.phase !== "idle" || !window || window.isDestroyed() || window.webContents.isDestroyed() ||',
            '            !nativeExportRouter || !captureHostPromise) return undefined;',
            '        return { window, frame: window.webContents.mainFrame, router: nativeExportRouter,',
            '            hostInit: captureHostPromise, epoch: captureRendererEpoch, exactProfile: app.getPath("userData") };',
            '    });',
        ].join('\n'),
    ],
    [
        '                return { ok: true, value: await nativeExportRouter.dispatch(event, request) };',
        [
            '                const original = nativeExportRouter.dispatch(event, request);',
            '                try { __hubLocalCancel.afterExport(event.senderFrame, request, original); } catch {}',
            '                return { ok: true, value: await original };',
        ].join('\n'),
    ],
    [
        "                const result = await dialog.showSaveDialog(window, {\n                    title: 'Export stored command captures',\n                    defaultPath: 'automation-results.' + extensions[format],\n                    filters: [{ name: format.toUpperCase(), extensions: [extensions[format]] }],\n                    properties: ['showOverwriteConfirmation'],\n                });\n                return result.canceled ? null : (result.filePath ?? null);",
        "                const saveDialogPending = dialog.showSaveDialog(window, {\n                    title: 'Export stored command captures',\n                    defaultPath: 'automation-results.' + extensions[format],\n                    filters: [{ name: format.toUpperCase(), extensions: [extensions[format]] }],\n                    properties: ['showOverwriteConfirmation'],\n                });\n                try {\n                    __hubFrozenMainAttachment.observeSavePending(captureHostPromise, format, saveDialogPending);\n                } catch {}\n                const result = await saveDialogPending;\n                try {\n                    __hubFrozenMainAttachment.observeActualSave(captureHostPromise, format, saveDialogPending, result);\n                } catch {}\n                return result.canceled ? null : (result.filePath ?? null);"
    ],
    [
        "        nativeExportRouter = createNativeExportRouter({\n            window: () => window,\n            appUrl,\n            open: captureHost,\n            unresolved: isCaptureExportCleanupFailure,\n            running: () => quit.phase === 'idle',\n        });\n        ipcMain.handle('hub:native-results-export', async (event, request) => {",
        "        nativeExportRouter = createNativeExportRouter({\n            window: () => window,\n            appUrl,\n            open: captureHost,\n            unresolved: isCaptureExportCleanupFailure,\n            running: () => quit.phase === 'idle',\n        });\n        try {\n            __hubFrozenMainAttachment.observeTrustedWindow(window, app.getPath('userData'),\n                ownsProfile, quit.phase === 'idle');\n        } catch {}\n        ipcMain.handle('hub:native-results-export', async (event, request) => {"
    ],
    [
        "    app.on('window-all-closed', () => app.quit());",
        "    app.on('window-all-closed', () => {\n        try { __hubFrozenMainAttachment.observeWindowAllClosed(window); } catch {}\n        app.quit();\n    });"
    ],
    [
        "        if (quit.phase === 'ready') return;",
        "        if (quit.phase === 'ready') {\n            try { __hubFrozenMainAttachment.observeOriginalQuitReady(); } catch {}\n            return;\n        }"
    ]
] as const;

function exactReplace(source: string, before: string, after: string) {
    const parts = source.split(before);
    if (parts.length !== 2) throw Error('Frozen native main observation anchor changed.');
    return parts[0] + after + parts[1];
}

export function prepareFrozenNativeCancelMainTransform(
    profile: 'frozen-v060-25940ec-results-cancel',
    source: Parameters<typeof checkFrozenNativeCancelSource>[0],
) {
    if (profile !== 'frozen-v060-25940ec-results-cancel')
        throw Error('Explicit frozen native Cancel profile required.');
    checkFrozenNativeCancelSource(source);
    return (name: string, bytes: Buffer): string => {
        if (name !== 'electron/main.ts' || !Buffer.isBuffer(bytes) ||
            createHash('sha256').update(bytes).digest('hex') !==
                '00e61d84ff7364a40f9d7c598736f0c3f4820d0b821354d5c4ed1e05d912ba30')
            throw Error('Frozen main source not admitted.');
        const parts = bytes.toString('utf8').split(anchor);
        if (parts.length !== 2) throw Error('Frozen trusted capture callback changed.');
        let transformed = parts[0] + replacement + parts[1];
        for (const [before, after] of observationAnchors)
            transformed = exactReplace(transformed, before, after);
        return prefix + transformed;
    };
}
