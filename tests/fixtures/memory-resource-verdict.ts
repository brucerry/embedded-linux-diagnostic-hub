import {
    ownerKinds,
    viewerOwnerKinds,
    soakCoverage,
    viewerCoverage,
    type QualificationDriver,
} from './memory-resource-core';
import { requireObservedClosure } from '../../scripts/lib/owned-child.mjs';

export {
    QualificationBlocked,
    memoryMetrics,
    validateMemoryPolicy,
    validateProcessSample,
    MemoryAssessment,
} from '../../scripts/lib/memory-assessment.mjs';
export function requirements(component: boolean, supported: string[], viewer: boolean) {
    return {
        coverage: [
            ...new Set([
                ...(component ? supported : soakCoverage),
                ...(viewer ? viewerCoverage : []),
            ]),
        ],
        owners: [...(!component ? ownerKinds : []), ...(viewer ? viewerOwnerKinds : [])],
    };
}
export type Exit = { code: number | null; signal: string | null; timedOut?: boolean };
export function childTermination(exit: Exit) {
    return exit.timedOut
        ? 'terminated-after-timeout'
        : exit.signal !== null
          ? 'signalled'
          : exit.code === 0
            ? 'normal-success'
            : exit.code === 1
              ? 'normal-failure'
              : 'unexpected-exit-code';
}
export function requireNegativeDetection(
    control: string,
    outer: Exit,
    receipt: Exit & { childExit?: string; samplerFailure?: unknown },
    log: string,
    expected: RegExp,
    expectedPolicySHA256: string | null = null,
) {
    requireObservedClosure(outer);
    requireObservedClosure((receipt as any).lifecycle);
    if (
        (receipt as any).evidenceClosed !== true ||
        (receipt as any).verdict !== 'EXPECTED_NEGATIVE_DETECTED'
    )
        throw Error(`${control}: incomplete or unrelated negative receipt.`);
    if ((receipt as any).policySHA256 !== expectedPolicySHA256)
        throw Error(`${control}: exact policy bytes were not enforced.`);
    if (outer.code !== 1 || outer.signal !== null)
        throw Error(`${control}: outer diagnostic did not exit normally with code 1.`);
    if (
        receipt.code !== 1 ||
        receipt.signal !== null ||
        receipt.timedOut !== false ||
        receipt.samplerFailure != null ||
        receipt.childExit !== 'normal-failure'
    )
        throw Error(`${control}: abnormal/unknown child exit is not leak detection.`);
    if (!expected.test(log)) throw Error(`${control}: failed for an unrelated reason.`);
}

export type ProcessSample = Awaited<ReturnType<QualificationDriver['sampleProcesses']>>[number];
export type MemoryPolicy = import('../../scripts/lib/memory-assessment.mjs').MemoryPolicy;
