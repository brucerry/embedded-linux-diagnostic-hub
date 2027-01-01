import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

test('the confirmed draft ID reaches every job that stages, consumes or publishes Mac assets', async () => {
    const yaml = createRequire(import.meta.url)('js-yaml');
    const flow = async (file: string) =>
        yaml.load(await readFile('.github/workflows/' + file + '.yml', 'utf8'));
    const jobs = (await flow('release')).jobs;
    const draft = jobs.draft;
    const steps = draft.steps.filter((step: { id?: string }) =>
        ['request', 'confirm'].includes(step.id ?? ''),
    );
    assert.deepEqual(
        steps.map((step: { run: string }) => step.run),
        ['node scripts/release-draft.mjs request', 'node scripts/release-draft.mjs confirm'],
    );
    for (const step of steps) {
        assert.equal(step.if, "github.ref == 'refs/tags/v0.6.0'");
        assert.equal(step['continue-on-error'], undefined);
    }
    assert.equal(steps[1].env.HUB_REQUESTED_DRAFT, '${{ steps.request.outputs.draft }}');
    assert.equal(steps[1].env.HUB_PREVIOUS_RELEASE_IDS, '${{ steps.request.outputs.previous }}');
    assert.equal(draft.outputs['draft-id'], '${{ steps.confirm.outputs.confirmed }}');
    for (const job of [
        'macos',
        'installer-receipts',
        'mac-product-receipts',
        'qualify-staged-macos',
        'publish',
    ]) {
        const lane = jobs[job];
        assert.ok([lane.needs].flat().includes('draft'));
        assert.equal(
            lane.uses ? lane.with['draft-id'] : lane.env.HUB_DRAFT_ID,
            '${{ needs.draft.outputs.draft-id }}',
        );
    }
    const mac = await flow('macos-release');
    assert.equal(mac.jobs.build.steps.at(-1).env.HUB_DRAFT_ID, '${{ inputs.draft-id }}');
    assert.equal(
        (await flow('seal-installers')).jobs.installer.env.HUB_DRAFT_ID,
        '${{ inputs.draft-id }}',
    );
    assert.equal((await flow('qualify-products')).env.HUB_DRAFT_ID, '${{ inputs.draft-id }}');
});

// Local request/response contract only. No remote or live credential is used.
test('only a new private draft can complete the request and confirmation steps', async (t) => {
    const cwd = await mkdtemp(path.join(tmpdir(), 'hub-draft-request-'));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
    git('init', '--quiet');
    git(
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'user.name=test',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '--quiet',
        '--allow-empty',
        '-m',
        'Local unit fixture',
    );
    git('-c', 'tag.gpgsign=false', 'tag', 'v0.6.0');
    const commit = git('rev-parse', 'HEAD');
    await writeFile(path.join(cwd, 'package.json'), JSON.stringify({ version: '0.6.0' }));
    const transport = path.join(cwd, 'transport.mjs');
    await writeFile(
        transport,
        [
            "import assert from 'node:assert/strict';",
            'const {CASE:c,GITHUB_SHA:sha}=process.env;',
            "const api='https://api.github.com/repos/brucerry/embedded-linux-diagnostic-hub';",
            "const request={tag_name:'v0.6.0',target_commitish:sha,name:'v0.6.0',body:'Diagnostic Hub guarded draft; source='+sha+'; tag=v0.6.0; run=123456; attempt=1',draft:true,prerelease:false};",
            "const owner={type:'User',id:88369201,login:'brucerry'};",
            "const draft={...request,id:17,published_at:null,assets:[],author:c==='other'?{...owner,id:13}:owner};",
            'const reply=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers});',
            'globalThis.fetch=async(url,init)=>{',
            ' const auth=init.headers.Authorization;',
            " assert.equal(init.redirect,auth?'error':'manual');",
            " if(!auth && String(url)===api+'/releases/410956079')return reply({},c==='missing-control'?404:200);",
            " if(!auth && String(url)===api+'/releases/17')return reply({},c==='exposed'?200:404);",
            " assert.equal(auth,'Bearer local-fixture');",
            ' if(url===api)return reply({private:false,id:1405501450,owner});',
            " if(url===api+'/releases?per_page=100&page=1')return reply(c==='existing'||process.argv[2]==='confirm'?[draft]:[]);",
            " if(url===api+'/releases/17')return reply(c==='changed'?{...draft,target_commitish:'main'}:draft);",
            " assert.equal(url,api+'/releases');assert.equal(init.method,'POST');assert.deepEqual(JSON.parse(init.body),request);",
            " if(c==='denied')return reply({message:'Resource not accessible by integration'},403);",
            " if(c==='primary')return reply({},403,{'x-ratelimit-remaining':'0'});",
            " if(c==='secondary')return reply({},403,{'retry-after':'45'});",
            " if(c==='ambiguous')return reply({},403);",
            " if(c==='failed')return reply({},500);",
            ' return reply(draft,201);',
            '};',
        ].join('\n'),
    );
    const fixture = async (mode: string, scenario: string, expected: string, ok: boolean) => {
        const out = path.join(cwd, 'step.txt');
        await writeFile(out, '');
        const result = spawnSync(
            process.execPath,
            [
                '--import',
                pathToFileURL(transport).href,
                path.resolve('scripts/release-draft.mjs'),
                mode,
            ],
            {
                cwd,
                encoding: 'utf8',
                timeout: 15000,
                env: {
                    PATH: process.env.PATH,
                    SystemRoot: process.env.SystemRoot,
                    TMP: cwd,
                    TEMP: cwd,
                    TMPDIR: cwd,
                    GITHUB_ACTIONS: 'true',
                    GITHUB_REPOSITORY: 'brucerry/embedded-linux-diagnostic-hub',
                    GITHUB_SHA: commit,
                    GITHUB_REF: 'refs/tags/v0.6.0',
                    GITHUB_REF_NAME: 'v0.6.0',
                    GITHUB_RUN_ID: '123456',
                    GITHUB_RUN_ATTEMPT: '1',
                    GITHUB_EVENT_NAME: 'push',
                    GITHUB_JOB: 'draft',
                    GITHUB_OUTPUT: out,
                    CASE: scenario,
                    GH_TOKEN: 'local-fixture',
                    HUB_REQUESTED_DRAFT: expected,
                    HUB_PREVIOUS_RELEASE_IDS: scenario === 'reused' ? '[17]' : '[]',
                },
            },
        );
        assert.ifError(result.error);
        assert.equal(result.signal, null);
        assert.equal(
            result.status === 0,
            ok,
            mode + ' ' + scenario + ' ' + result.stderr.slice(0, 300),
        );
        const prior = mode === 'request' && scenario !== 'existing' ? 'previous=[]\n' : '';
        const resultLine = !ok
            ? ''
            : mode === 'request'
              ? 'draft=' + expected + '\n'
              : 'confirmed=17\n';
        assert.equal(await readFile(out, 'utf8'), prior + resultLine);
    };
    await fixture('request', 'success', '17', true);
    await fixture('confirm', 'success', '17', true);
    await fixture('request', 'denied', 'awaiting', true);
    await fixture('confirm', 'success', 'awaiting', true);
    for (const reason of ['existing', 'primary', 'secondary', 'ambiguous', 'failed'])
        await fixture('request', reason, '', false);
    for (const reason of ['changed', 'exposed', 'missing-control', 'other', 'reused'])
        await fixture('confirm', reason, 'awaiting', false);
    await fixture('confirm', 'success', '18', false);
    await fixture('confirm', 'success', '', false);
});
