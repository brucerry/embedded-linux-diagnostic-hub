// Run after npm run package:web with node --import tsx --test tests/shipping-page-observer-smoke.mts.
// Exercise the observer on the shipping renderer before starting the long GC matrices.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { chromium, firefox, webkit } from 'playwright';
import { build } from 'esbuild';
import { serveArchive } from './shipping-web.mts';
import { catalog, readyStockPage } from './fixtures/shipping-cycle.mts';
import { stagedAssetHash } from './fixtures/staged-workload';

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
const file = path.join('release', 'Diagnostic-Hub-Web-' + version + '.zip');
const { sha256 } = await stagedAssetHash(file);
const observer = await build({
    entryPoints: ['tests/fixtures/shipping-page-observer.ts'],
    bundle: true,
    write: false,
});

for (const engine of [chromium, firefox, webkit]) {
    test(
        engine.name() + ' binds the live capture repository in the packaged Automation page',
        async (t) => {
            const site = await serveArchive(file, sha256);
            t.after(() => site.close());
            const browser = await engine.launch();
            try {
                const page = await browser.newPage();
                await page.addInitScript({ content: observer.outputFiles[0].text });
                await page.goto(site.siteURL);
                assert.equal(await readyStockPage(page), 'indexeddb');
                // The Serial Results owner is memoized. An empty catalog must be read from the
                // actual store, so recognizing the surrounding Automation page alone cannot pass.
                assert.deepEqual(await catalog(page), []);
            } finally {
                await browser.close();
            }
        },
    );
}
