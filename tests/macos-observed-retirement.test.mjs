import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectMacObservedRetirement } from '../scripts/lib/macos-observed-retirement.mjs';

const root = 900;
function fixture() {
    return [
        {
            phase: 'armed',
            root,
            processes: [
                { pid: root, parentPid: 200, startSeconds: 100, startMicros: 42 },
                { pid: 901, parentPid: root, startSeconds: 101, startMicros: 5 },
                { pid: 902, parentPid: 901, startSeconds: 101, startMicros: 12 },
            ],
        },
        {
            phase: 'retired',
            root,
            processes: [
                { pid: root, notes: 0x80000000, absence: 'pid-absent' },
                { pid: 901, notes: 0x80000000, absence: 'pid-reused' },
                { pid: 902, notes: 0x80000000, absence: 'pid-absent' },
            ],
        },
    ];
}
const bytes = (records) =>
    Buffer.from(records.map((value) => JSON.stringify(value)).join('\n') + '\n');

test('retirement of exact observed identities leaves whole-tree authority unqualified', () => {
    assert.deepEqual(inspectMacObservedRetirement(bytes(fixture()), root), {
        status: 'observed-instances-retired',
        observedInstances: 3,
        observedDescendants: 2,
        physicalDescendantClosure: false,
        releaseAcceptance: false,
    });
});

for (const [name, mutate] of [
    ['unbound parent', ([armed]) => (armed.processes[2].parentPid = 1000)],
    ['duplicate identity', ([armed]) => (armed.processes[2].pid = 901)],
    ['missing exit', ([, retired]) => retired.processes.pop()],
    ['unbound exit', ([, retired]) => (retired.processes[2].pid = 1000)],
    ['root substitution', ([armed]) => (armed.root = 1000)],
    ['uninformative event', ([, retired]) => (retired.processes[0].notes = 0)],
    ['unreaped identity', ([, retired]) => (retired.processes[1].absence = 'zombie')],
    ['forged authority', ([, retired]) => (retired.physicalDescendantClosure = true)],
    ['extra raw record', (records) => records.push(records[0])],
]) {
    test(`refuses ${name}`, () => {
        const records = fixture();
        mutate(records);
        assert.throws(() => inspectMacObservedRetirement(bytes(records), root));
    });
}
