import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { processTable } from './fixtures/shipping-processes.mts';

// Check the OS observer before taking custody of an application. Only this
// process's own identity and memory are examined here.
const monitor = await processTable();
let observed: string | undefined;
const durations: number[] = [];
try {
    for (let i = 0; i < 8; i++) {
        const began = performance.now();
        const rows = await monitor.read();
        durations.push(Math.ceil(performance.now() - began));
        const [self, ...others] = rows.filter((r) => r.pid === process.pid);
        assert.equal(others.length, 0);
        assert.equal(self?.parent, process.ppid);
        assert.ok(
            self.created && self.rssBytes && self.rssBytes > 0,
            'Missing process creation identity or RSS for the sampler client.',
        );
        observed ??= self.created;
        assert.equal(self.created, observed);
        await delay(100);
    }
} finally {
    await monitor.close();
}
console.log(
    JSON.stringify({
        platform: process.platform,
        arch: process.arch,
        samples: durations.length,
        maxReadMs: Math.max(...durations),
    }),
);
