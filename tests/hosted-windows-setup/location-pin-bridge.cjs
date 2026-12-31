'use strict';
// Source-only bridge for the exact read-only Windows authority API.
// Never invoke a launch/terminate/window operation on this capability.
const { expectedNamed } = require('./location-prebind.cjs');
const parse = (x) => (typeof x === 'string' ? JSON.parse(x) : x);
function verifyPinFacts(facts, expected) {
    if (
        !facts ||
        facts.leaseScope !== 'named-executable-and-asar' ||
        facts.fileLeasesRetained !== true ||
        facts.physicalLoadedBytesVerified !== false ||
        facts.releaseAcceptance !== false ||
        facts.host?.adminMember !== false ||
        facts.host?.elevated !== false ||
        facts.host?.integrityRid !== 8192 ||
        !Array.isArray(facts.files) ||
        facts.files.length !== 2
    )
        throw Error('pin-facts-unconfirmed');
    for (let i = 0; i < 2; i++) {
        const got = facts.files[i],
            want = expected[i];
        if (
            got.relativePath !== want.relativePath ||
            got.size !== want.size ||
            got.sha256 !== want.sha256 ||
            !/^[0-9a-f]{32}$/.test(got.fileId) ||
            !/^[0-9a-f]{16}$/.test(got.volumeSerial)
        )
            throw Error('pin-member-unconfirmed');
    }
    return true;
}
function verifyReleaseFacts(f) {
    if (
        !f ||
        f.readHandlesClosed !== true ||
        f.retainedUnknown !== false ||
        f.processOwnership !== false ||
        f.physicalDescendantClosure !== false ||
        f.releaseAcceptance !== false ||
        !Number.isSafeInteger(f.closedCount) ||
        !Number.isSafeInteger(f.totalCount) ||
        f.closedCount !== f.totalCount ||
        f.totalCount <= 0
    )
        throw Error('pin-release-unconfirmed');
    return true;
}
function prepareNamedPin(native, bound, commit, version) {
    const expected = expectedNamed(bound, commit, version),
        cap = native.prepare({ root: bound.payload, expectedFiles: expected });
    let pinStarted = false,
        pinned = false,
        releaseStarted = false,
        dispatchStarted = false,
        dispatchReserved = false;
    return {
        async pin() {
            if (pinStarted || releaseStarted) throw Error('pin-not-fresh');
            pinStarted = true;
            const facts = parse(await native.pinFiles(cap));
            verifyPinFacts(facts, expected);
            pinned = true;
            return true;
        },
        async dispatch(setup, deadline) {
            if (!pinned || dispatchReserved || releaseStarted)
                throw Error('location-dispatch-not-fresh');
            dispatchReserved = true;
            dispatchStarted = true;
            try {
                return await native.requestSetupNext(setup, cap, deadline);
            } catch (error) {
                if (error?.locationReleaseEligible === true) {
                    dispatchStarted = false;
                }
                throw error;
            }
        },
        async release() {
            if (!pinStarted || releaseStarted || dispatchStarted) throw Error('release-not-fresh');
            releaseStarted = true;
            const f = parse(await native.release(cap));
            verifyReleaseFacts(f);
            pinned = false;
            return true;
        },
        get pinned() {
            return pinned;
        },
    };
}
module.exports = { prepareNamedPin, verifyPinFacts, verifyReleaseFacts };
