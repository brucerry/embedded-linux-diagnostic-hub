import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { UpdateReports } from '../../electron/update-reports.ts';
import { parseReport } from '../../shared/report.ts';
import { demoSnapshot } from '../../tests/fixtures/snapshots.ts';

export async function seedSavedProfile(profile: string) {
    await mkdir(profile, { recursive: true, mode: 0o700 });
    const knownHosts = path.join(profile, 'known-hosts.json');
    await writeFile(
        knownHosts,
        JSON.stringify({ 'example.invalid:22': 'SHA256:' + 'A'.repeat(43) }),
        {
            flag: 'wx',
            mode: 0o600,
        },
    );
    const directory = path.join(profile, 'update-reports');
    const snapshot = demoSnapshot();
    const backup = await new UpdateReports(directory).save('preserve', snapshot);
    assert.ok(backup);
    const report = path.join(directory, 'report-' + backup.id + '.json');
    assert.deepEqual(parseReport(await readFile(report, 'utf8')), snapshot);
    return { knownHosts, updateReport: report };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    assert.equal(process.argv.length, 3);
    const directory = path.resolve(process.argv[2]);
    const seed = await seedSavedProfile(directory);
    await writeFile(
        path.join(directory, 'fixture.json'),
        JSON.stringify({
            knownHosts: path.relative(directory, seed.knownHosts),
            updateReport: path.relative(directory, seed.updateReport),
        }) + '\n',
        { flag: 'wx', mode: 0o600 },
    );
}
