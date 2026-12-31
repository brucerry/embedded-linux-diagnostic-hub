// Executed in the isolated packaged main process via Playwright. Restrict observations
// to the one invocation registered by this program. Do not expose debug IPC in the app.
export async function observeNativeMainRuntime(
    { app, ipcMain, BrowserWindow },
    { operation, projection },
) {
    if (
        !app.isPackaged ||
        BrowserWindow.getAllWindows().length !== 1 ||
        !globalThis.__hubNativeControl ||
        Object.hasOwn(globalThis, '__hubRegistrationObserver')
    )
        throw Error('Unavailable private native boundary.');
    const handler = ipcMain._invokeHandlers.get('hub:native-results-export');
    if (typeof handler !== 'function') throw Error('Native export registration disappeared.');
    const inspector = process.getBuiltinModule('node:inspector');
    const session = new inspector.Session();
    const objectGroup = 'hub-disposable-process';
    session.connect();
    const call = (method, params) =>
        new Promise((resolve, reject) =>
            session.post(method, params, (err, res) => (err ? reject(err) : resolve(res))),
        );
    const props = async (objectId) => {
        if (!objectId) throw Error('Native inspection object missing.');
        const value = await call('Runtime.getProperties', { objectId, ownProperties: true });
        if (value.exceptionDetails) throw Error('Unobserved native object.');
        return value;
    };
    try {
        Object.defineProperty(globalThis, '__hubRegistrationObserver', {
            value: handler,
            configurable: true,
        });
        const { result } = await call('Runtime.evaluate', {
            expression: 'globalThis.__hubRegistrationObserver',
            objectGroup,
        });
        const listener = await props(result.objectId);
        const chain = await props(
            listener.internalProperties.find((p) => p.name === '[[Scopes]]').value.objectId,
        );
        const names = [
            'activity',
            'window',
            'ownsProfile',
            'collectionTask',
            'hostVerification',
            'ssh',
            'connectionAttempts',
            'captureHostPromise',
            'consoleService',
            'reportExports',
            'updateOwnership',
            'quit',
            'nativeExportRouter',
        ];
        const records = new Map();
        for (const [index, kind] of ['Closure', 'Block'].entries()) {
            const object = chain.result.find((p) => p.name === String(index)).value;
            if (object.description !== kind) throw Error('Native registration context changed.');
            for (const entry of (await props(object.objectId)).result) {
                if (!names.includes(entry.name)) continue;
                if (records.has(entry.name)) throw Error('Ambiguous closure identity.');
                records.set(entry.name, entry.value);
            }
        }
        if (records.size !== names.length) throw Error('Native lifetime reference missing.');
        const properties = (await props(records.get('captureHostPromise').objectId))
            .internalProperties;
        const state = properties.find((item) => item.name === '[[PromiseState]]').value.value;
        if (state !== 'fulfilled') throw Error('Real native capture host has not settled.');
        records.set('capture', properties.find((item) => item.name === '[[PromiseResult]]').value);
        records.set('captureOpening', { value: Number(state === 'pending') });
        records.set('captureOpeningUnconfirmed', { value: Number(state !== 'fulfilled') });
        const args = [...records.values()].map((ref) =>
            ref.objectId ? { objectId: ref.objectId } : { value: ref.value },
        );
        const body =
            'function(' +
            [...records.keys()].join(',') +
            '){' +
            projection +
            '\nreturn hubNativeProbe.project({' +
            [...records.keys()].join(',') +
            '},' +
            JSON.stringify(operation) +
            ');}';
        const projected = await call('Runtime.callFunctionOn', {
            objectId: result.objectId,
            objectGroup,
            returnByValue: true,
            functionDeclaration: body,
            arguments: args,
        });
        if (projected.exceptionDetails)
            throw Error(
                'Native observer failed: ' +
                    String(
                        projected.exceptionDetails.exception?.description ??
                            'unknown observer error',
                    )
                        .split('\n')[0]
                        .slice(0, 120),
            );
        return projected.result.value;
    } finally {
        delete globalThis.__hubRegistrationObserver;
        try {
            await call('Runtime.releaseObjectGroup', { objectGroup });
        } finally {
            session.disconnect();
        }
    }
}
export function prepareNativeControl({ app, dialog, session }, { directory, portable }) {
    const path = process.getBuiltinModule('node:path');
    const fs = process.getBuiltinModule('node:fs');
    if (
        !app.isPackaged ||
        !path.isAbsolute(directory) ||
        !fs.statSync(directory).isDirectory() ||
        fs.readdirSync(directory).length ||
        Object.hasOwn(globalThis, '__hubNativeControl')
    )
        throw Error('Require a fresh local sink in the isolated app.');
    const state = { path: null, directory, dialogs: 0, count: 0, download: null };
    Object.defineProperty(globalThis, '__hubNativeControl', { value: state });
    dialog.showSaveDialog = async () => {
        if (!state.path || path.dirname(state.path) !== directory)
            throw Error('Unexpected Save dialog.');
        state.dialogs++;
        return { canceled: false, filePath: state.path };
    };
    if (!portable)
        session.defaultSession.on('will-download', (_event, item) => {
            if (!state.path || path.dirname(state.path) !== directory || state.download)
                throw Error('Unexpected native download.');
            item.setSavePath(state.path);
            state.count++;
            state.download = 'started';
            item.once('done', (_event, serviceState) => (state.download = serviceState));
        });
    return true;
}

export function nativeSink(_electron, action) {
    const state = globalThis.__hubNativeControl;
    const path = process.getBuiltinModule('node:path');
    if (action !== 'status') {
        if (action === 'reset') {
            state.path = null;
            state.download = null;
        } else {
            if (state.path || state.download || path.dirname(action) !== state.directory)
                throw Error('Unreviewed or concurrent output.');
            state.path = action;
        }
    }
    return { download: state.download, dialogs: state.dialogs, count: state.count };
}
