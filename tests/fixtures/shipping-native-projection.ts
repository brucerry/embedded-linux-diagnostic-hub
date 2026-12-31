import {
    projectNativeMain,
    observeNativeCapture,
    observeNativeActivity,
    observeNativeConsole,
} from './memory-product-native-main-state';

// This projection is evaluated against live objects, never against a summary supplied by the renderer.
export function project(variables: Record<string, any>, operation: string) {
    const { ssh, consoleService, captureHostPromise, activity, nativeExportRouter, window } =
        variables;
    const control = globalThis as typeof globalThis & {
        __hubNativeControl: {
            held?: { entered: boolean; release(): void; finished: boolean; mode: string };
            lease?: string;
        };
    };
    const marker = control.__hubNativeControl;
    const base = projectNativeMain(variables);
    const host = variables.capture;
    if (!host || !captureHostPromise || base.quitPhase !== 'idle' || !base.ownsProfile)
        throw Error('The packaged primary has no settled capture host.');
    if (operation === 'arm-hold' || operation === 'arm-failure') {
        const store = host.store;
        if (
            marker.held ||
            Object.hasOwn(store, 'read') ||
            typeof store.read !== 'function' ||
            host.exports.size
        )
            throw Error('Capture observer already busy.');
        const read = store.read;
        let release!: () => void;
        const wait = new Promise<void>((resolve) => {
            release = resolve;
        });
        const ticket: { entered: boolean; release(): void; finished: boolean; mode: string } = {
            entered: false,
            finished: false,
            mode: operation,
            release,
        };
        marker.held = ticket;
        // Acknowledge only after the actual generator has acquired a reader and delivered a
        // real frame. Keep it owned until the renderer cancels through production IPC.
        store.read = async function* (this: unknown, id: string) {
            if (this !== store || !host.exports.size || ticket.entered)
                throw Error('Unexpected controlled read.');
            delete store.read;
            try {
                for await (const entry of read.call(store, id)) {
                    if (entry.type === 'frame' && !ticket.entered) {
                        ticket.entered = true;
                        if (operation === 'arm-failure')
                            throw Error('Isolated read control interrupted a real Results stream.');
                        await wait;
                    }
                    yield entry;
                }
            } finally {
                ticket.finished = true;
            }
        };
    } else if (operation === 'release') {
        if (!marker.held?.entered || marker.held.finished) throw Error('No held reader.');
        marker.held.release();
    } else if (operation === 'finish') {
        if (!marker.held?.finished || !marker.held.entered || Object.hasOwn(host.store, 'read'))
            throw Error('Reader not joined.');
        delete marker.held;
    } else if (operation === 'before-minimize') {
        if (marker.lease || !activity.lease || window.isMinimized())
            throw Error('No exclusive active lease.');
        marker.lease = activity.lease;
        window.minimize();
    } else if (operation === 'restore') window.restore();
    else if (operation === 'after-restore') {
        if (!marker.lease || marker.lease !== activity.lease || window.isMinimized())
            throw Error('Activity changed.');
        delete marker.lease;
    } else if (operation !== 'observe') throw Error('Unknown test operation.');
    const console = observeNativeConsole(consoleService);
    return {
        main: base,
        ssh: ssh.ownershipSnapshot,
        sshHasResources: ssh.hasResources,
        console: console.snapshot,
        consoleHasResources: console.hasResources,
        activity: observeNativeActivity(activity),
        capture: observeNativeCapture(host),
        catalogFile: host.store.catalogFile ?? null,
        exportState: host.ownedResultsExport.status(),
        ingressState: nativeExportRouter.state(),
        window: {
            id: window.id,
            minimized: window.isMinimized(),
            backgroundThrottling: window.webContents.getBackgroundThrottling(),
            leaseRetained: marker.lease === undefined ? null : marker.lease === activity.lease,
        },
        controlledRead: marker.held
            ? {
                  entered: marker.held.entered,
                  finished: marker.held.finished,
                  mode: marker.held.mode,
              }
            : null,
    };
}
