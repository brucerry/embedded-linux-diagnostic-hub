import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WINDOWS_SETUP_NATIVE_EXE } from '../../shared/windows-setup-native';

const source = fileURLToPath(
    new URL('../../native/windows-setup/setup-native.cc', import.meta.url),
);

export function windowsSetupNativeFile(file: string) {
    const stat = lstatSync(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1);
    assert.ok(
        stat.size >= 256 && stat.size <= 1024 * 1024,
        'Windows Setup helper size is invalid.',
    );
    const bytes = readFileSync(file);
    assert.equal(bytes.length, stat.size);
    const header = bytes.readUInt32LE(0x3c);
    assert.ok(bytes.readUInt16LE(0) === 0x5a4d && header >= 64 && header + 26 <= bytes.length);
    assert.equal(bytes.readUInt32LE(header), 0x4550);
    assert.equal(bytes.readUInt16LE(header + 4), 0x8664, 'Setup helper must target Windows x64.');
    assert.equal(bytes.readUInt16LE(header + 24), 0x20b);
    assert.equal(
        bytes.readUInt16LE(header + 22) & 0x2000,
        0,
        'Setup helper must be an executable.',
    );
    return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
}

function localBuildPath(candidate: string) {
    assert.ok(
        path.isAbsolute(candidate) && !/[\x00-\x1f"%!&|<>^]/.test(candidate),
        'Invalid MSVC path.',
    );
    const physical = realpathSync.native(candidate);
    assert.ok(!/[\x00-\x1f"%!&|<>^]/.test(physical), 'Invalid physical MSVC path.');
    return physical;
}

export function buildWindowsSetupNative(directory: string) {
    const programFiles = process.env['ProgramFiles(x86)'];
    const systemRoot = process.env.SystemRoot;
    assert.ok(programFiles && systemRoot, 'Missing Windows build directory settings.');
    const vswhere = localBuildPath(
        path.join(programFiles, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe'),
    );
    const visualStudio = localBuildPath(
        execFileSync(
            vswhere,
            [
                '-latest',
                '-products',
                '*',
                '-requires',
                'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
                '-property',
                'installationPath',
                '-utf8',
            ],
            { encoding: 'utf8', windowsHide: true, timeout: 15000, maxBuffer: 16384 },
        ).trim(),
    );
    const devcmd = localBuildPath(path.join(visualStudio, 'Common7', 'Tools', 'VsDevCmd.bat'));
    const version = readFileSync(
        path.join(visualStudio, 'VC', 'Auxiliary', 'Build', 'Microsoft.VCToolsVersion.default.txt'),
        'utf8',
    ).trim();
    assert.match(version, /^14\.\d+\.\d+$/, 'Windows Setup requires a supported MSVC toolchain.');
    const compiler = localBuildPath(
        path.join(visualStudio, 'VC', 'Tools', 'MSVC', version, 'bin', 'Hostx64', 'x64', 'cl.exe'),
    );
    const cmd = localBuildPath(path.join(systemRoot, 'System32', 'cmd.exe'));
    const workingDirectory = localBuildPath(directory);
    const output = path.join(workingDirectory, WINDOWS_SETUP_NATIVE_EXE);
    const build = [
        '@echo off',
        'call "%HUB_SETUP_BUILD_DEVCMD%" -no_logo -arch=x64 -host_arch=x64',
        'if errorlevel 1 exit /b 1',
        'if /i not "%VSCMD_ARG_TGT_ARCH%"=="x64" exit /b 1',
        'if /i not "%VCToolsVersion%"=="%HUB_SETUP_BUILD_CL_VERSION%" exit /b 1',
        '"%HUB_SETUP_BUILD_CL%" /nologo /std:c++17 /W4 /WX /O2 /MT /EHsc /guard:cf /DUNICODE /D_UNICODE /Fe"%HUB_SETUP_BUILD_EXE%" "%HUB_SETUP_BUILD_SOURCE%" /link /MACHINE:X64 /DYNAMICBASE /NXCOMPAT advapi32.lib',
        'exit /b %errorlevel%',
    ].join('\r\n');
    writeFileSync(path.join(workingDirectory, 'compile.cmd'), build, {
        flag: 'wx',
        encoding: 'ascii',
    });
    const overrides = new Set(['CL', '_CL_', 'LINK', '_LINK_']);
    const environment = Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !overrides.has(name.toUpperCase())),
    );
    execFileSync(cmd, ['/d', '/v:off', '/c', 'compile.cmd'], {
        cwd: workingDirectory,
        env: {
            ...environment,
            HUB_SETUP_BUILD_DEVCMD: devcmd,
            HUB_SETUP_BUILD_CL: compiler,
            HUB_SETUP_BUILD_CL_VERSION: version,
            HUB_SETUP_BUILD_EXE: output,
            HUB_SETUP_BUILD_SOURCE: localBuildPath(source),
        },
        stdio: 'inherit',
        windowsHide: true,
        timeout: 120000,
    });
    return { file: output, ...windowsSetupNativeFile(output) };
}
