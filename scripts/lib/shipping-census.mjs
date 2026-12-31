import assert from 'node:assert/strict';
import { memoryMetrics } from './memory-assessment.mjs';

// Project a second, live operating-system snapshot without exposing any other
// job on the VM. This traversal does not consult ProcessSampler's PID history,
// runtime telemetry, the proposed role set, or a list of expected children.
export function readProductCensus(table, roots) {
    assert.ok(roots.length && new Set(roots).size === roots.length);
    const pending = [...roots],
        rows = [],
        found = new Set();
    while (pending.length) {
        const pid = pending.pop();
        assert.ok(
            Number.isSafeInteger(pid) && pid > 1 && !found.has(pid),
            'Invalid process ancestry.',
        );
        found.add(pid);
        const candidates = table.filter((v) => v.pid === pid);
        assert.equal(candidates.length, 1, 'A root or descendant is not uniquely live.');
        const [{ parent, created, rssBytes }] = candidates;
        assert.ok(Number.isSafeInteger(parent) && parent >= 1 && parent !== pid);
        assert.ok(typeof created === 'string' && created.length > 0 && created.length < 128);
        assert.ok(Number.isSafeInteger(rssBytes) && rssBytes > 0);
        rows.push({ pid, parent, created, rssBytes });
        assert.ok(rows.length <= 256);
        for (const row of table) if (row.parent === pid) pending.push(row.pid);
    }
    return rows.sort((a, b) => a.pid - b.pid);
}

export function processRoots(host) {
    return host.desktop ? [host.desktop.holder] : [host.browser.root, host.gateway.process.pid];
}

export function checkProductCensus(census, binding, processes) {
    const roots = processRoots(binding.host);
    assert.deepEqual(readProductCensus(census, roots), census);
    const key = ({ pid, created }) => JSON.stringify([pid, created]);
    const measured = processes.filter((i) => i.role !== 'controller-target');
    const keys = (rows) => rows.map(key).sort();
    assert.deepEqual(keys(census), keys(measured), 'Incomplete OS process coverage.');
    assert.deepEqual(
        keys(census),
        keys(binding.images.filter((i) => i.role !== 'controller-target')),
    );
    const worker = binding.images.find((v) => v.role === 'controller-target');
    assert.ok(worker);
    for (const root of roots)
        assert.equal(
            census.find((p) => p.pid === root).parent,
            worker.pid,
            'Foreign product root.',
        );
    return census.map(({ pid, created, parent }) => ({ pid, created, parent }));
}

export function applicableMetrics(role, kind) {
    if (role === 'electron-main') return ['heapUsedBytes', 'externalBytes', 'rssBytes'];
    if (['controller-target', 'gateway'].includes(role)) return [...memoryMetrics];
    if (role === 'renderer' && kind !== 'webkit' && kind !== 'firefox')
        return ['heapUsedBytes', 'rssBytes'];
    return ['rssBytes'];
}

// Classify the retained guest processes separately from transient processes,
// whose PID/creation history and retirement must be proved during shutdown.
export function requiredCoverage(kind, images) {
    const desktop = ['electron-main', 'electron-gpu', 'electron-utility'];
    const required = ['controller-target', 'renderer'];
    const optional = [];
    const linux = kind === 'linux-folder' || kind === 'linux-appimage';
    const chrome = kind === 'chromium' || kind === 'gateway';
    if (kind === 'firefox')
        required.push('gateway', 'browser', 'forkserver', 'socket', 'extensions', 'rdd', 'utility');
    else if (kind === 'webkit') required.push('gateway', 'browser', 'browser-host', 'network');
    else if (chrome) required.push('gateway', 'browser', 'gpu', 'network.mojom.networkservice');
    else required.push(...desktop);
    if (kind === 'linux-appimage' || kind === 'win32-x64') required.push('launcher');
    if (chrome || linux) {
        required.push('linux-zygote');
        optional.push('linux-sandbox');
        const host = images.find((p) => p.role === (chrome ? 'browser' : 'electron-main'));
        for (const p of images.filter((i) => ['linux-zygote', 'linux-sandbox'].includes(i.role))) {
            assert.equal(p.sha256, host.sha256);
            assert.equal(p.path, host.path);
            assert.equal(p.bytes, host.bytes);
        }
    }
    for (const name of required)
        assert.ok(
            images.some((p) => p.role === name),
            'Missing required process role ' + name,
        );
    const roles = [...new Set(images.map((p) => p.role))].sort();
    return Object.fromEntries(
        roles.map((role) => {
            assert.ok(
                required.includes(role) || optional.includes(role),
                'Unclassified process role ' + role,
            );
            const instances = images.filter((p) => p.role === role).length;
            if (role === 'linux-zygote') assert.ok(instances >= 2 && instances <= 3);
            else assert.equal(instances, 1, 'Ambiguous role ' + role);
            const metrics = applicableMetrics(role, kind);
            const unavailable = memoryMetrics.filter((name) => !metrics.includes(name));
            const reason =
                metrics.length === 4
                    ? null
                    : role === 'electron-main'
                      ? 'Embedded Electron reports zero for the Node ArrayBuffer counter even with live buffers. Verify backing memory against external bytes and RSS.'
                      : metrics.length === 2
                        ? 'The Chromium heap API reports JS heap and combined backing storage, without Node external or ArrayBuffer counters.'
                        : role === 'renderer'
                          ? 'Firefox and WebKit do not expose a supported per-process JS heap breakdown to this observer. Retention controls measure OS RSS.'
                          : 'Operating system process with RSS accounting only. No per-process JS allocator telemetry.';
            return [role, { instances, metrics, unavailable, reason }];
        }),
    );
}
