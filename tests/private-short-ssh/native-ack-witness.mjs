export function nativeAckWitness(command) {
    let selected, pending, invalid = false, done = false, next = 0;
    const bytes = {stdout: 0, stderr: 0};
    return Object.freeze({
        observe(request, result) {
            if (request.action === 'start' && request.request.command === command) {
                if (selected || result?.protocol !== 1) { invalid = true; return; }
                selected = {id: request.request.id, connection: request.request.connection};
                return;
            }
            if (!selected || request.id !== selected.id || request.connection !== selected.connection) return;
            if (request.action === 'read' && result?.type === 'data') {
                if (done || pending || result.id !== selected.id || result.sequence !== next ||
                    !['stdout','stderr'].includes(result.stream) ||
                    !Number.isInteger(result.totalBytes) || result.totalBytes <= 0 ||
                    bytes.stdout + bytes.stderr + result.totalBytes > 96) { invalid = true; return; }
                pending = {stream: result.stream, size: result.totalBytes};
            }
            if (request.action === 'ack' && result?.ok === true) {
                if (done || !pending || request.sequence !== next) { invalid = true; return; }
                bytes[pending.stream] += pending.size;
                ++next;
                pending = undefined;
            }
            if (request.action === 'finalize' && result?.ok === true) done = true;
        },
        snapshot() {
            return { acknowledgments: next, ...bytes, invalid, done,
                prefixAcknowledged: !invalid && !pending && !done && bytes.stdout === 64 && bytes.stderr === 32 };
        },
    });
}
