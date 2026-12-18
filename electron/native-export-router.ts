import { trustedFrameHandler } from './trusted-ipc';
import { createNativeExportIngress } from './native-export-ingress';
type Ports = Parameters<typeof createNativeExportIngress>[0];
type TrustedWindow = Parameters<typeof trustedFrameHandler>[0];
type FrameEvent = Parameters<ReturnType<typeof trustedFrameHandler>>[0];
export function createNativeExportRouter(options: {
    window: TrustedWindow;
    appUrl: string;
    open: Ports['open'];
    unresolved: Ports['unresolved'];
    running(): boolean;
}) {
    const authorize = trustedFrameHandler(options.window, options.appUrl, () => {});
    type Generation = { event?: FrameEvent };
    let epoch: Generation = {};
    const ingress = createNativeExportIngress({
        open: options.open,
        unresolved: options.unresolved,
        admissible(g) {
            if (g !== epoch || !options.running() || !epoch.event) return false;
            try {
                authorize(epoch.event);
                return true;
            } catch {
                return false;
            }
        },
    });
    function rotate() {
        const prior = epoch;
        epoch = {};
        return ingress.retire(prior);
    }
    return {
        dispatch(event: FrameEvent, input: unknown) {
            authorize(event);
            if (!options.running()) throw Error('Native export admission closed.');
            if (epoch.event && epoch.event.senderFrame !== event.senderFrame)
                throw Error('Native export frame changed without lifecycle reset.');
            epoch.event = event;
            return ingress.dispatch(epoch, input);
        },
        rotate,
        drain: ingress.drain,
        state: ingress.state,
    };
}
