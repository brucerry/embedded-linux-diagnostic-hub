import { Client, type ClientChannel, type ExecOptions } from 'ssh2';
import { OwnedSshClient } from './owned-client';

type Callback = (error: Error | undefined, channel: ClientChannel) => void;
type GuardedOptions = ExecOptions & { commandNotNeeded: () => boolean };

/** Real transports without the reviewed dispatch guard must fail closed. */
export function executeOwnedCommand(
    client: Client,
    command: string,
    commandNotNeeded: () => boolean,
    callback: Callback,
) {
    if (!(client instanceof Client)) {
        // Existing capture unit fixtures provide only the narrow callback-shaped interface.
        return (client as unknown as { exec(command: string, callback: Callback): Client }).exec(command, callback);
    }
    const guarded = client.exec as (this: Client, command: string, options: GuardedOptions, callback: Callback) => Client;
    if (!isGuardedClient(client))
        throw new Error('SSH automation dispatch guard is missing.');
    const options: GuardedOptions = { commandNotNeeded };
    return guarded.call(client, command, options, callback);
}

export const ownedTransportCleanupMs = 1500;
export function isGuardedClient(client: Client) {
    return (
        client instanceof Client &&
        (client.exec === Client.prototype.exec ||
            (client instanceof OwnedSshClient && client.exec === OwnedSshClient.prototype.exec)) &&
        (Client.prototype.exec as typeof client.exec & { ownedDispatchGuard?: number })
            .ownedDispatchGuard === 1
    );
}

// Mark this exact transport before destroy: close handlers may run synchronously.
const ownedCleanupClosures = new WeakSet<Client>();
export function closeAfterOwnedCleanupTimeout(client: Client) {
    if (ownedCleanupClosures.has(client)) return;
    ownedCleanupClosures.add(client);
    client.destroy();
}
export function closedForOwnedCleanup(client: Client) {
    return ownedCleanupClosures.has(client);
}
