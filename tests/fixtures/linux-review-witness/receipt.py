"""Validate only fixed, independently corroborated installer observation markers."""
import json

PREFIX = b'DH_INSTALL_REVIEW_WITNESS '
STAGES = {
    'source', 'preparing', 'prompt', 'fresh-review', 'transaction',
}
REVIEW = {'not-entered', 'entered', 'returned', 'threw'}
REASONS = {'activity-incomplete', 'parent-inventory-incomplete', 'parent-identity-refused', 'source-parent-mismatch', 'parent-alias', 'driver-preparation-missing', 'source-bytes-refused', 'source-version-refused', 'other', 'not-applicable'}
CENSUS = {'not-observed', 'in-progress', 'pid-limit', 'pid-vanished', 'exe-vanished', 'exe-inaccessible', 'exe-path-refused', 'pid-identity-changed', 'pid-set-changed', 'active-slot', 'all-slots-inactive'}
HOLD = b'Linux setup stopped with retained unresolved ownership.'

def unique(items):
    result = {}
    for k, v in items:
        if k in result:
            raise ValueError('duplicate witness key')
        result[k] = v
    return result

def read_witness(transcript, *, target_absent, no_apply):
    if not isinstance(transcript, bytes) or len(transcript) > 32768 or not target_absent or not no_apply:
        raise ValueError('invalid review-only context')
    lines = transcript.splitlines()
    candidates = [line.removeprefix(PREFIX) for line in lines if line.startswith(PREFIX)]
    if len(candidates) != 1 or len(candidates[0]) > 300 or sum(line.startswith(HOLD) for line in lines) != 1:
        raise ValueError('missing or ambiguous hold witness')
    raw = json.loads(candidates[0].decode('ascii'), object_pairs_hook=unique)
    if not isinstance(raw, dict) or raw.keys() != {'review', 'pending', 'phaseBeforeHold', 'validationReason','censusReason'}:
        raise ValueError('unexpected witness keys')
    review, pending, phase = (raw[k] for k in ('review', 'pending', 'phaseBeforeHold'))
    if not isinstance(review, str) or review not in REVIEW or type(pending) is not bool or not isinstance(phase, str) or phase not in STAGES:
        raise ValueError('unexpected witness values')
    reason = raw['validationReason']
    if not isinstance(reason, str) or reason not in REASONS:
        raise ValueError('unexpected validation reason')
    census = raw['censusReason']
    if not isinstance(census, str) or census not in CENSUS:
        raise ValueError('unexpected census reason')
    return review, pending, phase, reason, census

def classify(witness):
    review, pending, phase, _, _ = witness
    if review == 'not-entered' and not pending and phase in {'source', 'preparing'}:
        return ('before-terminal', phase)
    if (review, pending, phase) == ('not-entered', False, 'prompt'):
        return ('before-terminal-request', 'prompt')
    if review in {'returned','threw'} and phase == 'prompt':
        return ('terminal-entered', 'prompt')
    # Seeing a hold after a later phase or before an evidence boundary is not proof.
    raise ValueError('unclassified custody witness')
