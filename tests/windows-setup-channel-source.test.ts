import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    access,
    mkdir,
    mkdtemp,
    readFile,
    realpath,
    rmdir,
    unlink,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decodeSetupINI, setupChannel } from '../electron/setup-channel';

const nsi = readFileSync(new URL('../build/windows-setup.nsi', import.meta.url), 'utf8');
const block = nsi.match(/Function \$\{PREFIX\}CallWorker\n([\s\S]*?)\nFunctionEnd/)?.[1];
assert.ok(block, 'the shared NSIS worker function is required');

function ordered(text: string, tokens: readonly string[]) {
    let cursor = 0;
    for (const token of tokens) {
        const index = text.indexOf(token, cursor);
        assert.ok(index >= cursor, 'missing or misordered source guard: ' + token);
        cursor = index + token.length;
    }
}

test('NSIS source expands only its own plugin directory before extracting or constructing worker paths', () => {
    const extract = nsi.match(/Function \$\{PREFIX\}ExtractWorker\n([\s\S]*?)\nFunctionEnd/)?.[1];
    assert.ok(extract);
    ordered(extract, [
        'InitPluginsDir',
        'GetLongPathNameW(w "$PLUGINSDIR"',
        'StrCpy $HubPluginDir $0',
        'GetLongPathNameW(w "$HubPluginDir"',
        'GetShortPathNameW(w "$PLUGINSDIR"',
        'GetShortPathNameW(w "$HubPluginDir"',
        'GetFileAttributesW(w "$PLUGINSDIR")',
        'GetFileAttributesW(w "$HubPluginDir")',
        'IntOp $2 $1 & 1024',
        'SetOutPath "$HubPluginDir\\payload"',
        'File /r ',
    ]);
    assert.doesNotMatch(block, /\$PLUGINSDIR/);
    assert.ok(nsi.includes('WriteUninstaller "$HubPluginDir\\Uninstall Diagnostic Hub.exe"'));
    assert.ok(block.includes('IntOp $2 $2 + 126'));
});

test('NSIS source creates a new bounded request channel before each worker call', () => {
    ordered(block, [
        'StrCmp $HubChannelParked 1 workerChannelParked',
        'IntOp $HubCallIndex $HubCallIndex + 1',
        '$HubCallIndex > 1024',
        'StrCpy $5 "$HubPluginDir\\hub-call-$HubCallIndex"',
        'StrCpy $HubRequest "$5\\setup-request.ini"',
        'StrCpy $HubResponse "$5\\setup-response.ini"',
        'CreateDirectoryW(w r5, p 0) i.r1',
        'StrCmp $1 0 requestDirectoryFailed',
        'GetFileAttributesW(w r5) i.r1',
        'GetFileAttributesW(w "$HubRequest") i.r1 ?e',
        'StrCmp $4 2',
        'GetFileAttributesW(w "$HubResponse") i.r1 ?e',
        'StrCmp $4 2',
        'CreateFileW(w "$HubRequest", i 0x40000000, i 0, p 0, i 1, i 0x80, p 0) p.r0',
        'workerEnvironmentReady:',
        'GetFileAttributesW(w "$HubResponse") i.r1 ?e',
        'StrCmp $4 2',
        'ExecWait ',
    ]);
    assert.equal((block.match(/CreateDirectoryW\(/g) ?? []).length, 1);
    assert.equal(
        (block.match(/GetFileAttributesW\(w "\$HubResponse"\) i\.r1 \?e/g) ?? []).length,
        2,
    );
    assert.doesNotMatch(block, /\bIfFileExists\b|FileOpen \$0 "\$HubRequest" w/);
    assert.match(nsi, /!insertmacro WorkerFunctions ""\n!insertmacro WorkerFunctions "un\."/);
    assert.doesNotMatch(block, /\b(?:Delete|RMDir)\s/);
});

test('NSIS source guards UTF-16 request writes, explicit BOM and complete readback before launch', () => {
    assert.doesNotMatch(block, /\bWriteINIStr\b/);
    assert.equal(
        (block.match(/FileWriteUTF16LE [^\n]+\n  IfErrors requestWriteFailed/g) ?? []).length,
        9,
    );
    for (const field of [
        'operation',
        'root',
        'token',
        'consent',
        'startMenu',
        'desktop',
        'launch',
        'uninstaller',
    ])
        assert.ok(block.includes('FileWriteUTF16LE $0 "' + field + '='));
    ordered(block, [
        '$4 > 1022',
        '$2 > 16384',
        'FileWriteUTF16LE /BOM',
        'FlushFileBuffers(p r0) i.r1',
        'StrCmp $1 0 requestWriteFailed',
        'CloseHandle(p r0) i.r1',
        'StrCmp $1 0 requestCloseFailed',
        'FileOpen $0 "$HubRequest" r',
        'FileReadWord $0 $1',
        'StrCmp $1 65279',
        'FileReadUTF16LE $0 $1',
        'FileSeek $0 0 CUR $1',
        'StrCmp $1 -1 requestReadFailed',
        'StrCmp $1 $2',
        'FileSeek $0 0 END $1',
        'StrCmp $1 -1 requestReadFailed',
        'StrCmp $1 $2',
        'CloseHandle(p r0) i.r1',
        'StrCmp $1 0 requestCloseFailed',
        'ExecWait ',
    ]);
});

test('NSIS source distinguishes launch, fresh response, exit parity, and uncertain retirement', () => {
    assert.match(block, /ExecWait [^\n]+\n  IfErrors workerLaunchFailed\n  StrCpy \$3 \$0/);
    ordered(block, [
        'FileOpen $0 "$HubResponse" r',
        'IfErrors workerResponseMissing',
        'FileSeek $0 0 END $1',
        '$1 > 65536',
        'FileSeek $0 0 SET $1',
        'FileReadWord $0 $1',
        'StrCmp $1 65279',
        'StrCmpS $1 "[setup]$\\r$\\n"',
        'StrCmpS $1 "product=DiagnosticHub$\\r$\\n"',
        'StrCmpS $1 "ok=1$\\r$\\n" workerResponseOK',
        'StrCmpS $1 "ok=0$\\r$\\n" workerResponseRefused workerResponseMalformed',
        'workerResponseOK:',
        'StrCmp $3 0',
        'Goto workerExitFailed',
        'ReadINIStr $1 "$HubResponse" setup ok',
        'StrCmpS $1 "1"',
        'StrCpy $0 "ok"',
        'workerResponseRefused:',
        'StrCmp $3 0 workerCachedResponseFailed',
        'ReadINIStr $1 "$HubResponse" setup ok',
        'StrCmpS $1 "0"',
        'Goto workerFailed',
    ]);
    assert.match(block, /workerLaunchFailed:\n  StrCpy \$HubChannelParked 1/);
    assert.match(block, /requestCloseFailed:\n  StrCpy \$HubChannelParked 1/);
    assert.match(block, /workerResponseCloseFailed:\n  StrCpy \$HubChannelParked 1/);
});

test('worker channel fixture does not inherit an earlier operation response across separate parents', async () => {
    const root = await realpath(await mkdtemp(path.join(tmpdir(), 'hub-channel-generation-')));
    const first = path.join(root, 'hub-call-1'),
        second = path.join(root, 'hub-call-2');
    const firstRequest = path.join(first, 'setup-request.ini'),
        firstResponse = path.join(first, 'setup-response.ini');
    const secondRequest = path.join(second, 'setup-request.ini'),
        secondResponse = path.join(second, 'setup-response.ini');
    const bytes = Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from(
            '[setup]\r\noperation=probe\r\nroot=fixture\r\ntoken=\r\nconsent=0\r\nstartMenu=0\r\ndesktop=0\r\nlaunch=0\r\nuninstaller=fixture\r\n',
            'utf16le',
        ),
    ]);
    await mkdir(first);
    await mkdir(second);
    try {
        await writeFile(firstRequest, bytes, { flag: 'wx' });
        const firstChannel = await setupChannel(firstRequest, firstResponse);
        await firstChannel.write({ ok: 1, message: 'prior result' });
        const prior = await readFile(firstResponse);
        await writeFile(secondRequest, bytes, { flag: 'wx' });
        const secondChannel = await setupChannel(secondRequest, secondResponse);
        assert.equal(secondChannel.request, decodeSetupINI(bytes));
        await assert.rejects(access(secondResponse), { code: 'ENOENT' });
        await secondChannel.write({ ok: 0, message: 'current refusal' });
        assert.deepEqual(await readFile(firstResponse), prior);
        assert.match(
            decodeSetupINI(await readFile(secondResponse)),
            /^\[setup\]\r\nproduct=DiagnosticHub\r\nok=0\r\n/,
        );
    } finally {
        for (const file of [secondResponse, secondRequest, firstResponse, firstRequest]) {
            try {
                await unlink(file);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
        }
        await rmdir(second);
        await rmdir(first);
        await rmdir(root);
    }
});
