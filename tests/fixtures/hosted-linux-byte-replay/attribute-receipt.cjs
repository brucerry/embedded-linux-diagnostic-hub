'use strict';
const a = require('node:assert/strict');
const account = require('./attribute.cjs');
module.exports = function attribute(snapshot, expected = 2113, full = 16 * 1024, prompt = 17) {
    const { intervalEvidence, producerTiming, produced } = snapshot;
    a.equal(producerTiming?.chunks, expected);
    a.equal(intervalEvidence?.timingOverflow, false);
    const { producerGaps, receiveTimings } = intervalEvidence;
    const measures = account(producerGaps, receiveTimings, expected);
    a.equal(produced, (expected - 1) * full + prompt);
    a.equal(receiveTimings.reduce((n, row, i) => {
        a.equal(row.length, 5);
        a.equal(row[4], i === expected - 1 ? prompt : full);
        // Web Serial fixture queues no future chunks. Capture for i starts after i was
        // enqueued and finishes before the next pull becomes visible to this fixture.
        if (i < expected - 1) {
            a.ok(row[1] >= producerGaps[i][1]);
            a.ok(row[3] <= producerGaps[i][2]);
        }
        return n + row[4];
    }, 0), produced);
    a.ok(Number.isFinite(producerTiming.betweenPumpsMs));
    a.ok(Math.abs(measures.totalMs - producerTiming.betweenPumpsMs) < .001);
    return { ...measures, matchedReceiveCount: expected, evidenceBytes: produced };
};
