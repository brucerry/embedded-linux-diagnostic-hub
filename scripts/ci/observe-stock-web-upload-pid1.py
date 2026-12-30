"""Independently join and retain one stock Web upload observation under PID1."""
import importlib.util
import json
import os
from pathlib import Path
import sys


def main():
    node, engine = sys.argv[1:]
    root = Path.cwd()
    directory = root / 'validation/stock-web-handoff/evidence'
    source = root / 'scripts/ci/observe-web-linux-pid1-reaper.py'
    spec = importlib.util.spec_from_file_location('web_pid1_wait_only', source)
    reaper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(reaper)
    require = reaper.require
    require(directory.resolve(strict=True) == directory)
    require(Path(node).is_absolute() and Path(node).resolve(strict=True) == Path(node))
    require(engine in reaper.ENGINES)
    witness = reaper.observe_namespace([node, str(root / 'scripts/ci/observe-stock-web-upload.mjs'), engine])
    selection_bytes, selection = reaper.retained(directory / 'selection.json')
    build_bytes, build = reaper.retained(directory / 'stock-web-build.json')
    stock, selected = json.loads(build_bytes), json.loads(selection_bytes)
    startup_bytes, startup = reaper.retained(directory / (engine + '-startup.json'))
    browser_bytes, browser = reaper.retained(directory / (engine + '-direct-browser.json'))
    case, direct = json.loads(startup_bytes), json.loads(browser_bytes)
    require(build in selected['records'])
    require(case['kind'] == 'same-run-stock-web-startup/v1' and case['engine'] == engine
            and case['source'] == stock['source'] == selected['source'] and case['archive'] == stock['archive']
            and case['uploadSelection'] == selection and case['stockPortabilityCase'] == stock['cases'][engine]
            and case['browserVersion'] == stock['cases'][engine]['browserVersion']
            and case['pageClosed'] is True and case['hostJoined'] is True and case['releaseAcceptance'] is False)
    require(direct['engine'] == engine and direct['startupSHA256'] == startup['sha256']
            and direct['schemaVersion'] == 2 and direct['scope'] == 'direct-browser-only-awaiting-pid1-proof'
            and direct['releaseAcceptance'] is False and direct['postClosePids'] is None)
    require(direct['namespaceObserver'] == {
        'pid': witness['directObserver']['pid'], 'startTicks': witness['directObserver']['startTicks'],
        'namespaceInode': witness['namespaceInit']['namespaceInode'],
        'reaperStartTicks': witness['namespaceInit']['startTicks'],
    })
    require(direct['directBrowser']['parent'] == witness['directObserver']['pid'])
    require(direct['directBrowser']['exit'] == direct['directBrowser']['close'] == {'code': 0, 'signal': None})
    require(direct['sdk'] == dict.fromkeys(('pageClosed', 'contextClosed', 'browserDisconnected', 'serverClosed'), True))
    if engine == 'webkit':
        runtime = case['runtimeDescendant']
        launcher = direct['directBrowser']
        require(runtime['executable']['basename'] == 'MiniBrowser'
                and runtime['chain'][0]['pid'] in direct['activePids']
                and runtime['chain'][-1] == {key: launcher[key] for key in ('pid', 'parent', 'startTicks')}
                and all(left['parent'] == right['pid'] for left, right in zip(runtime['chain'], runtime['chain'][1:])))
    else:
        require(case['runtimeDescendant'] is None)
        require(direct['directBrowser']['executable']['basename'] in
                {'chromium': {'chrome', 'chromium'}, 'firefox': {'firefox', 'firefox-bin'}}[engine])
    result = {'kind': 'same-run-stock-web-pid1-retirement/v1', 'engine': engine,
              'selection': selection, 'startup': startup, 'directBrowser': browser,
              **witness, 'releaseAcceptance': False}
    with (directory / (engine + '-retirement.json')).open('x', encoding='utf8') as report:
        json.dump(result, report, separators=(',', ':'))
        report.write('\n')
        report.flush()
        os.fsync(report.fileno())
    print(f'Stock Web upload startup and normal private namespace retirement observed for {engine}.')


if __name__ == '__main__':
    try:
        main()
    except (OSError, RuntimeError, AssertionError, KeyError, ValueError):
        print('STOCK_WEB_PID1=bounded-witness-refused', file=sys.stderr)
        sys.exit(1)
