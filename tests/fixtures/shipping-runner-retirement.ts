import type { FlowRunner } from '../../src/features/automation/runner';
import { probeFields, runnerCustody } from './memory-product-ownership';

type Runner = Pick<FlowRunner, 'busy' | 'cleanupPending'>;
type State = { busy: boolean; cleanupPending: boolean };
type Retirement = {
    owner: WeakRef<Runner>;
    terminal?: State;
    failure?: string;
};

function idle(owner: Runner): State {
    const { busy, cleanupPending } = owner;
    const custody = runnerCustody(owner);
    if (
        busy !== false ||
        cleanupPending !== false ||
        custody.producer ||
        custody.cleanup ||
        custody.details.controller
    )
        throw Error('Retired Automation runner still owns work.');
    return { busy, cleanupPending };
}

// The stock runner clears active in its finalizer. Observe that exact promise before React
// drops its last reference. Only the promise reaction needs the owner, never the stored
// result. A later GC must neither erase cleanup proof nor turn a lost task into success.
export function observeRetirement(owner: Runner, phase: 'serial' | 'viewer'): Retirement {
    const observation: Retirement = { owner: new WeakRef(owner) };
    if (phase === 'viewer') {
        observation.terminal = idle(owner);
        return observation;
    }
    const { active } = probeFields(owner, ['active']);
    if (
        phase !== 'serial' ||
        !(active instanceof Promise) ||
        owner.busy !== true ||
        owner.cleanupPending !== false
    )
        throw Error('Expected the active serial flow at unmount.');
    void active.then(
        () => {
            try {
                observation.terminal = idle(owner);
            } catch (error) {
                observation.failure = String(error);
            }
        },
        () => {
            observation.failure = 'Retired Automation task rejected.';
        },
    );
    return observation;
}

export function retirementState(observation: Retirement): State {
    if (observation.failure !== undefined) throw Error(observation.failure);
    const owner = observation.owner.deref();
    if (observation.terminal) {
        if (owner) idle(owner);
        return { ...observation.terminal };
    }
    if (!owner || owner.busy !== true || owner.cleanupPending !== false)
        throw Error('Missing serial runner or unverified cleanup before retirement.');
    return { busy: owner.busy, cleanupPending: owner.cleanupPending };
}

export function assertRetired(observation: Retirement) {
    const state = retirementState(observation);
    if (!observation.terminal || state.busy || state.cleanupPending)
        throw Error('Cannot remount Automation before cleanup finishes.');
}
