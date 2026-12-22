"""No-product Chromium TLS capability with independent PID1/loopback custody."""
import ipaddress
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys

EXPECTED_BRANCH = 'refs/heads/ci/v060-web-isolated-https-capability-20261222'


def require(condition):
    if not condition:
        raise ValueError('scope')


def check_network():
    require(os.getpid() == 1 and os.getuid() == os.geteuid() == int(os.environ['RUNNER_UID']) > 0
            and os.getgid() == os.getegid() == int(os.environ['RUNNER_GID']) > 0)
    network = os.readlink('/proc/self/ns/net')
    require(network == os.environ['CONFIGURED_NET_NS'] and network != os.environ['HOST_NET_NS'])
    with open('/proc/self/status', encoding='ascii') as status:
        rows = dict(row.split(':', 1) for row in status if ':' in row)
    for cap in ('CapInh', 'CapPrm', 'CapEff', 'CapAmb'):
        require(int(rows[cap].strip(), 16) == 0)

    def ip(*args):
        return json.loads(subprocess.check_output(['/usr/sbin/ip', *args], timeout=2,
                                                  stderr=subprocess.DEVNULL))

    interfaces = ip('-j', 'address', 'show')
    require(len(interfaces) == 1)
    loop, = interfaces
    require(loop['ifname'] == 'lo' and 'LOOPBACK' in loop['flags'] and 'UP' in loop['flags'])
    addresses = [ipaddress.ip_address(row['local']) for row in loop['addr_info']]
    require(all(addr.is_loopback for addr in addresses) and ipaddress.ip_address('127.0.0.1') in addresses)
    for family in ('-4', '-6'):
        for route in ip('-j', family, 'route', 'show', 'table', 'all'):
            require(route.get('dev') == 'lo' and 'gateway' not in route
                    and ipaddress.ip_network(route['dst'], strict=False).is_loopback)


try:
    require(len(sys.argv) == 2 and os.environ['GITHUB_REF'] == EXPECTED_BRANCH
            and os.environ['GITHUB_RUN_ATTEMPT'] == '1')
    node = Path(sys.argv[1])
    require(node.is_absolute() and node.resolve(strict=True) == node)
    check_network()
    observe = runpy.run_path('scripts/ci/observe-web-linux-pid1-reaper.py')['observe_namespace']
    result = observe([str(node), 'scripts/ci/observe-web-isolated-https-capability.mjs'])
    require(result['baselinePids'] == result['postClosePids'] == [[1], [1]])
    require(result['directObserver']['exitCode'] == 0 and result['directObserver']['signal'] is None)
    check_network()
    print('WEB_ISOLATED_HTTPS_PID1=ordinary-closure-and-loopback-only PRODUCT_TEST=false')
except (OSError, ValueError, RuntimeError, AssertionError, KeyError, subprocess.SubprocessError):
    print('WEB_ISOLATED_HTTPS_PID1=nonpass', file=sys.stderr, flush=True)
    sys.exit(1)
