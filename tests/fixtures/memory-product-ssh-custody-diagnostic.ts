/** Read-only source diagnostic. No packaged or release credit. */
import { observeHostStreams } from './memory-product-host-ownership';
import type { DeviceMonitor } from '../../backend/ssh/monitor';
import type { DesktopConnectionAttempts } from '../../electron/connection-attempts';

export function assertNativeSshOwnersRetired(
    monitor: Pick<DeviceMonitor, 'ownershipSnapshot' | 'hasResources'>,
    attempts: Pick<DesktopConnectionAttempts, 'busy'>,
) {
    const value = monitor.ownershipSnapshot;
    const counts = observeHostStreams(value.streams);
    if (Object.values(counts).some((n) => n !== 0))
        throw Error('Native SSH stream custody not retired.');
    if (attempts.busy !== false)
        throw Error('Native SSH connection attempt not retired.');
    if (monitor.hasResources !== false || value.connected !== false || value.collecting !== false ||
        !Array.isArray(value.connections) || value.connections.length !== 0 ||
        value.pendingOperations !== 0 || value.independentExecution !== 0 ||
        value.consoleActor !== 0 || value.clockRead !== 0)
        throw Error('Native SSH transport custody not retired.');
}
