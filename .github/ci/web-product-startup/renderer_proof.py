"""Strict checking of a deliberately narrow, inactive Chromium sandbox probe record."""
import re

FORBIDDEN = {'--no-sandbox', '--disable-seccomp-filter-sandbox', '--disable-namespace-sandbox',
             '--disable-setuid-sandbox', '--single-process', '--no-zygote', '--disable-gpu-sandbox'}
HEX = re.compile(r'[a-f0-9]{64}')


def need(ok, message):
    if not ok:
        raise ValueError(message)


def number(n, minimum=0):
    return type(n) is int and minimum <= n <= 2**63 - 1


def inspect_status(p):
    need(type(p) is dict and p.keys() == {'pid', 'start', 'nsPids', 'seccomp', 'filters',
                                         'noNewPrivs', 'effectiveCaps'}, 'unexpected process evidence')
    need(number(p['pid'], 2) and number(p['start'], 1), 'invalid process identity')
    nsp = p['nsPids']
    need(type(nsp) is list and 1 <= len(nsp) <= 8 and all(number(x, 1) for x in nsp)
         and nsp[0] == p['pid'], 'invalid namespace PID chain');
    need(number(p['seccomp']) and p['seccomp'] in (0, 1, 2) and number(p['filters'])
         and type(p['noNewPrivs']) is bool and p['effectiveCaps'] == '0000000000000000',
         'invalid privilege observation')
    return p


def verify(capture, independently_expected_sha):
    need(type(independently_expected_sha) is str and HEX.fullmatch(independently_expected_sha),
         'invalid independent executable pin')
    need(type(capture) is dict and capture.keys() == {'browserSHA256', 'launchFlags', 'browser',
                                                      'renderersBefore', 'renderersAfter', 'retirement'},
         'unexpected sandbox capture')
    need(capture['browserSHA256'] == independently_expected_sha, 'wrong browser executable')
    flags = capture['launchFlags']
    need(type(flags) is list and 0 < len(flags) <= 256 and
         all(type(x) is str and 0 < len(x) <= 2048 for x in flags), 'invalid observed launch arguments')
    need(not any(x.partition('=')[0] in FORBIDDEN for x in flags), 'sandbox-disabling launch argument')
    browser = inspect_status(capture['browser'])
    before, after = capture['renderersBefore'], capture['renderersAfter']
    need(type(before) is list and 1 <= len(before) <= 32 and type(after) is list and len(after) == len(before),
         'missing or unbounded renderer set')
    def verify_renderers(rows):
        indexed = {}
        for p in rows:
            inspect_status(p)
            need(p['pid'] != browser['pid'] and p['pid'] not in indexed and p['start'] >= browser['start'],
                 'foreign or duplicate renderer identity')
            need(p['seccomp'] == 2 and p['filters'] > browser['filters'] and p['noNewPrivs'] is True
                 and len(p['nsPids']) > len(browser['nsPids']), 'renderer isolation not established')
            indexed[p['pid']] = p
        return indexed
    need(verify_renderers(before) == verify_renderers(after), 'renderer identity or sandbox changed')
    end = capture['retirement']
    need(type(end) is dict and end.keys() == {'browserPid', 'browserStart', 'exitCode', 'signal', 'scopeEmpty'}
         and (end['browserPid'], end['browserStart']) == (browser['pid'], browser['start'])
         and number(end['exitCode']) and end['exitCode'] == 0 and end['signal'] is None
         and end['scopeEmpty'] is True, 'browser and private scope did not retire cleanly')
    return {'componentOnly': True, 'rendererEvidenceConsistent': True, 'releaseAcceptance': False}
