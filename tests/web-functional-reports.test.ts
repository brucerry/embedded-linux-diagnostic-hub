import test from 'node:test';
import assert from 'node:assert/strict';
import { webFunctionalVersions } from '../scripts/lib/web-functional-reports.mjs';

const archive = { name: 'test-package.zip', sha256: '1'.repeat(64), bytes: 789 };
function report(mode: 'normal' | 'forced') {
    const tests = ['firefox', 'webkit', 'chromium'].map((browser) => {
        const identity = { browser, version: '1', archive };
        const attachment = (name: string, value: unknown) => ({
            name,
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(value)).toString('base64'),
        });
        const result = {
            status: 'passed',
            retry: 0,
            attachments: [
                attachment('portable-web-archive', identity),
                attachment('shipped-web-functional-gc', {
                    kind: 'shipped-web-functional-gc',
                    ...identity,
                    gcMode: mode,
                    gcCheckpoints:
                        mode === 'normal'
                            ? []
                            : ['imported-report-exported', 'gateway-session-disconnected'],
                    releaseAcceptance: false,
                }),
            ],
        };
        return {
            projectName: browser,
            results: [result],
            status: 'expected',
            expectedStatus: 'passed',
        };
    });
    return {
        stats: { expected: 3, skipped: 0, flaky: 0, unexpected: 0 },
        errors: [],
        suites: [
            { file: 'website.spec.ts', specs: tests.map((item) => ({ ok: true, tests: [item] })) },
        ],
    };
}

for (const mode of ['normal', 'forced'] as const) {
    test(
        'Web functional report binds the archive, browsers and ' + mode + ' collection mode',
        () => {
            const v = report(mode);
            const verify = () => webFunctionalVersions(v, archive, mode);
            assert.deepEqual(verify(), { firefox: '1', webkit: '1', chromium: '1' });
            assert.throws(() =>
                webFunctionalVersions(v, archive, mode === 'forced' ? 'normal' : 'forced'),
            );
            assert.throws(() =>
                webFunctionalVersions(v, { ...archive, sha256: '2'.repeat(64) }, mode),
            );
            const specs = v.suites[0].specs;
            const result = specs[0].tests[0].results[0];
            result.retry++;
            assert.throws(verify);
            result.retry--;
            const first = result.attachments[1].body;
            result.attachments[1].body = specs[1].tests[0].results[0].attachments[1].body;
            assert.throws(verify);
            const original = JSON.parse(Buffer.from(first, 'base64').toString());
            original.gcCheckpoints = mode === 'normal' ? ['unexpected'] : [];
            result.attachments[1].body = Buffer.from(JSON.stringify(original)).toString('base64');
            assert.throws(verify);
            result.attachments[1].body = first;
            specs.pop();
            assert.throws(verify);
            specs.push(specs[0]);
            assert.throws(verify);
        },
    );
}
