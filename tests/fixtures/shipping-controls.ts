/** Fault inputs for the controller's isolated profile only. No app store methods, replies,
 * service worker sources or product bytes are replaced by these controls. */
export function shippingControls(repository: () => unknown) {
    const store = () => {
        const repo = repository() as { db: IDBDatabase; closed: boolean };
        if (!(repo.db instanceof IDBDatabase) || repo.closed)
            throw Error('Expected the mounted Web store.');
        return repo.db;
    };
    let hold: { id: string; entered: boolean; released: boolean; done?: Promise<void> } | undefined;
    let missing: { id: string; value: unknown } | undefined;
    const fence = (event: MessageEvent) => {
        if (
            !hold ||
            hold.entered ||
            event.origin !== location.origin ||
            event.data?.type !== 'capture-export-helper-ready' ||
            ![
                ...document.querySelectorAll<HTMLIFrameElement>(
                    'iframe[title="Capture export download"]',
                ),
            ].some((f) => f.contentWindow === event.source)
        )
            return;
        window.removeEventListener('message', fence, true);
        const ticket = hold;
        const transaction = store().transaction('frames', 'readwrite');
        const frames = transaction.objectStore('frames');
        const start = performance.now();
        ticket.done = new Promise<void>((resolve, reject) => {
            transaction.oncomplete = () =>
                ticket.released ? resolve() : reject(Error('Export read fence ended early.'));
            transaction.onabort = () => reject(Error('Export read fence aborted.'));
        });
        void ticket.done.catch(() => {});
        const next = () => {
            const request = frames.getKey([ticket.id, 0]);
            request.onsuccess = () => {
                if (ticket.released) return;
                if (request.result === undefined || performance.now() - start >= 12000) {
                    transaction.abort();
                    return;
                }
                ticket.entered = true;
                next();
            };
        };
        next();
    };
    async function missingFrame(id: string, restore: boolean) {
        if (restore ? missing?.id !== id : !!missing)
            throw Error('Invalid synthetic frame ownership.');
        const tx = store().transaction('frames', 'readwrite');
        const frames = tx.objectStore('frames');
        const key: IDBValidKey = [id, 0];
        await new Promise<void>((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(Error('Unable to change isolated test frame.'));
            if (restore) frames.add(missing!.value, key);
            else {
                const request = frames.get(key);
                request.onsuccess = () => {
                    if (request.result === undefined) {
                        tx.abort();
                        return;
                    }
                    missing = { id, value: request.result };
                    frames.delete(key);
                };
            }
        });
        if (restore) missing = undefined;
    }
    let viewer:
        | {
              action: 'hold' | 'oversize';
              format: 'pdf' | 'png';
              entered: boolean;
              terminated: boolean;
              target?: WeakRef<Worker>;
          }
        | undefined;
    const post = Worker.prototype.postMessage,
        terminate = Worker.prototype.terminate;
    Worker.prototype.postMessage = function (message, ...rest: unknown[]) {
        if (
            viewer &&
            !viewer.entered &&
            message?.format === viewer.format &&
            message.scene?.snapshot
        ) {
            viewer.entered = true;
            viewer.target = new WeakRef(this);
            if (viewer.action === 'hold') return;
            // Exercise the actual shipped PNG budget rejection before canvas allocation.
            message = { ...message, downscale: false, scene: { ...message.scene, width: 16385 } };
        }
        return Reflect.apply(post, this, [message, ...rest]);
    };
    Worker.prototype.terminate = function () {
        const result = Reflect.apply(terminate, this, []);
        if (viewer?.target?.deref() === this) viewer.terminated = true;
        return result;
    };
    let releaseOwner: (() => Promise<void>) | undefined;
    return {
        async retainedControl(control: string, release: boolean) {
            if (release) {
                if (!releaseOwner) throw Error('Missing control owner.');
                await releaseOwner();
                releaseOwner = undefined;
                return;
            }
            if (releaseOwner) throw Error('Control owner already active.');
            if (control === 'pin') {
                const repo = repository() as { pin(): Promise<{ release(): Promise<void> }> };
                const pin = await repo.pin();
                releaseOwner = () => pin.release();
            } else if (control === 'listener') {
                const held = () => {};
                window.addEventListener('hub-retention-control', held);
                releaseOwner = async () =>
                    window.removeEventListener('hub-retention-control', held);
            } else if (control === 'timer') {
                const timer = window.setInterval(() => {}, 60000);
                releaseOwner = async () => window.clearInterval(timer);
            } else throw Error('Unsupported owner control.');
        },
        async locks() {
            const name = store().name;
            const locks = await navigator.locks.query();
            const list = (items?: LockInfo[]) => {
                if (!items) throw Error('Missing Web Locks state.');
                return items
                    .filter((row) => row.name?.startsWith(name + ':'))
                    .map((row) => ({ name: row.name!.slice(name.length), mode: row.mode }));
            };
            return { held: list(locks.held), pending: list(locks.pending) };
        },
        holdNextRead(id: string) {
            if (hold || missing) throw Error('An export control is busy.');
            hold = { id, entered: false, released: false };
            window.addEventListener('message', fence, true);
        },
        heldRead: () => Boolean(hold?.entered && !hold.released),
        async releaseRead() {
            if (!hold?.entered || !hold.done) throw Error('No in-flight export read.');
            hold.released = true;
            await hold.done;
            hold = undefined;
        },
        missingFrame,
        armViewer(action: 'hold' | 'oversize', format: 'pdf' | 'png') {
            if (viewer) throw Error('Another viewer control is active.');
            viewer = { action, format, entered: false, terminated: false };
        },
        viewerState() {
            return viewer
                ? {
                      action: viewer.action,
                      format: viewer.format,
                      entered: viewer.entered,
                      terminated: viewer.terminated,
                  }
                : null;
        },
        finishViewer() {
            if (!viewer?.entered || !viewer.terminated) throw Error('Controlled worker remains.');
            viewer = undefined;
        },
        assertClean() {
            if (missing || hold || viewer) throw Error('An isolated control was not released.');
            return true;
        },
    };
}
declare global {
    interface Window {
        shippingControls: ReturnType<typeof shippingControls>;
    }
}
