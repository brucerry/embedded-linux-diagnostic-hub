import assert from 'node:assert/strict';
import test from 'node:test';
import { gatewayFailurePhaseLine } from '../scripts/lib/gateway-failure-phase.mjs';

test('only first fixed install and nested runtime failure labels are shown', () => {
    assert.equal(
        gatewayFailurePhaseLine({
            failurePhase: 'canonical-runtime',
            phase: 'later-phase',
            runtime: { failurePhase: 'unused-target-listen', phase: 'later-phase' },
        }),
        'GATEWAY_FAILURE_PHASE=canonical-runtime RUNTIME_PHASE=unused-target-listen\n',
    );
    assert.equal(
        gatewayFailurePhaseLine({
            failurePhase: 'service-event',
            runtime: { failurePhase: 'unused-target-listen' },
        }),
        'GATEWAY_FAILURE_PHASE=service-event RUNTIME_PHASE=not-classified\n',
    );
});

test('unknown phase, causes and arbitrary payloads are never printed', () => {
    for (const value of [
        null,
        {},
        {
            failurePhase: '/private/example\nINJECTED',
            phase: 'source-bridge',
            cause: new Error('private source data'),
            runtime: { failurePhase: '/private/target' },
        },
    ])
        assert.equal(
            gatewayFailurePhaseLine(value),
            'GATEWAY_FAILURE_PHASE=unclassified RUNTIME_PHASE=not-classified\n',
        );
    assert.equal(
        gatewayFailurePhaseLine({
            failurePhase: 'canonical-runtime',
            runtime: { failurePhase: 'private arbitrary value' },
        }),
        'GATEWAY_FAILURE_PHASE=canonical-runtime RUNTIME_PHASE=not-classified\n',
    );
});
