import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import ConsoleResultsView from '../../src/features/automation/capture/ConsoleResultsView';
import { IndexedDbConsoleJournal } from '../../src/features/automation/capture/indexeddb-console';
import { useConsoleResults } from '../../src/features/automation/capture/use-console-results';

// Expose production view and admission behavior. Only the timing of one real IndexedDB read is held.
export function mountConsoleRunningRegression() {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const root = createRoot(host);
    const originalList = IndexedDbConsoleJournal.prototype.list;
    let releaseHeld: (() => void) | undefined;
    let resumeCurrent: (() => void) | undefined;
    let resumePrevious: (() => void) | undefined;
    const state = {
        lists: 0,
        busy: false,
        admitted: false,
        failure: '',
        phase: 'idle',
        holdNext: false,
        setRunning(_value: boolean) {},
        quiesce() {},
        release() {
            releaseHeld?.();
            releaseHeld = undefined;
        },
        resume() {
            resumeCurrent?.();
        },
        staleResume() {
            resumePrevious?.();
        },
    };
    IndexedDbConsoleJournal.prototype.list = async function (...args) {
        state.lists++;
        if (state.holdNext) {
            state.holdNext = false;
            await new Promise<void>((resolve) => {
                releaseHeld = resolve;
            });
        }
        return originalList.apply(this, args);
    };
    function Fixture() {
        const [running, setRunning] = useState(false);
        const view = useConsoleResults({
            visible: true,
            running,
            revision: 0,
            onBusy(value) {
                state.busy = value;
            },
        });
        state.phase = running ? 'running' : 'idle';
        state.failure = view.message ?? '';
        state.setRunning = (value) => flushSync(() => setRunning(value));
        state.quiesce = () => {
            void view.quiesce().then(
                (resume) => {
                    resumePrevious = resumeCurrent;
                    resumeCurrent = resume;
                    state.admitted = true;
                },
                (error: unknown) => {
                    state.failure = error instanceof Error ? error.message : String(error);
                },
            );
        };
        return <ConsoleResultsView {...view} />;
    }
    flushSync(() => root.render(<Fixture />));
    return {
        state,
        dispose() {
            state.release();
            root.unmount();
            IndexedDbConsoleJournal.prototype.list = originalList;
            host.remove();
        },
    };
}
