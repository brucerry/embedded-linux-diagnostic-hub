// These two self-contained probes run only in separately spawned stock controls.
// Never add a handler, port, environment variable or debug hook to the application.
export function retainInProduct(_electron, { control, chunkMiB, release }) {
    if (!['js', 'buffer'].includes(control) || ![64, 128].includes(chunkMiB))
        throw Error('Unsupported retention control.');
    const key = Symbol.for('diagnostic-hub/isolated-retention-control');
    const blocks = (globalThis[key] ??= []);
    if (release) {
        if (!blocks.length) throw Error('Missing negative-control allocation.');
        const count = blocks.length;
        delete globalThis[key];
        if (Object.hasOwn(globalThis, key)) throw Error('Retention control owner still reachable.');
        return count;
    }
    if (blocks.length + chunkMiB > 384) throw Error('Control memory bound exceeded.');
    for (let i = 0; i < chunkMiB; i++) {
        // A live dense JS array or a distinct backing store. Touch every page.
        const value =
            control === 'js'
                ? new Array(131072).fill(1.125 + blocks.length)
                : typeof process === 'object' && process.versions?.node
                  ? process
                        .getBuiltinModule('node:buffer')
                        .Buffer.alloc(1048576, 1 + (blocks.length % 254))
                  : new Uint8Array(1048576).fill(1 + (blocks.length % 254));
        blocks.push(value);
    }
    return blocks.length;
}
export function retainInRenderer({ control, chunkMiB, release }) {
    if (!['js', 'buffer'].includes(control) || ![64, 128].includes(chunkMiB))
        throw Error('Unknown renderer control.');
    const key = Symbol.for('diagnostic-hub/isolated-retention-control');
    const blocks = (globalThis[key] ??= []);
    if (release) {
        if (!blocks.length) throw Error('Missing negative-control allocation.');
        const count = blocks.length;
        delete globalThis[key];
        if (Object.hasOwn(globalThis, key)) throw Error('Retention control owner still reachable.');
        return count;
    }
    if (blocks.length + chunkMiB > 384) throw Error('Control memory bound exceeded.');
    for (let i = 0; i < chunkMiB; i++)
        blocks.push(
            control === 'js'
                ? new Array(131072).fill(1.125 + blocks.length)
                : new Uint8Array(1048576).fill(1 + (blocks.length % 254)),
        );
    return blocks.length;
}
