# Memory qualification for Diagnostic Hub v0.6.0

The release needs both the Linux component gate and product measurements on the held packages. The
[qualification matrix](memory-qualification-matrix.json) lists the commanded workloads. Treat its
entries as requirements. Actual status comes from the verified records for one run.

## Freeze and identify the candidate

Finish the release source and commit it before collecting evidence. Record the full commit, Git
tree, source fingerprint, runtime, installed dependency inventory and exact launch flags. Start
again after a source change. Use a clean checkout and separate output directories under
`validation/`. On a shared machine, reserve the measurement window and release it only after all
owned processes have closed. Hosted jobs use separate machines. Never run the two observers
concurrently.

Use the source runner so `import.meta` works. It creates a content-addressed JS-only SSH profile for
the component harness and records the inputs. Verify the shipping SSH dependency separately.

```sh
node scripts/verify-shipping-ssh2.cjs
node scripts/memory-runtime.mjs --entry=identity --identity-for=fast --out=validation/memory/fast-runtime.json
node scripts/memory-runtime.mjs --entry=identity --identity-for=scale --out=validation/memory/scale-runtime.json
```

## Calibrate the Node component lanes

Run each profile separately in its matching environment. The Linux release build uses the fast
profile on Ubuntu 22.04 x64 with Node 24.22.2. The scale profile exercises 64 MiB of payload per
successful capture as a separate stress test.

```sh
node scripts/memory-runtime.mjs --entry=calibrate --profile=fast --out=validation/memory/calibration-fast
node scripts/memory-runtime.mjs --entry=calibrate --profile=scale --out=validation/memory/calibration-scale
```

Each command serializes ten sampled and unsampled pairs. Each child performs three warmups and
twelve measured cycles. Fast uses 1 MiB and a 120-second child deadline. Scale uses 64 MiB and a
900-second deadline. Real Serial and authenticated loopback SSH capture paths exercise success,
backpressure, cancellation, rearm, quota behavior and cleanup. The synthetic SSH server observes
receiver acknowledgments and bounds pending data. Both successful transfers must commit the full
payload. Preserve the first failure. Timeouts, sampler errors, missing records, abnormal exits,
identity changes and unresolved owners invalidate the collection.

An independent reviewer checks the exact raw files, ten distinct sampled hashes and paired controls,
closure, warmup stability, ranges, slopes and observer cost. The generated `policy-review.json` is
an unsigned draft with no ceilings. Document the quantitative basis for each ceiling and the
rationale for accepting the negative controls. Do not promote observed maxima automatically. Policy
bytes apply to their exact source, runtime, observer and payload.

After review, stage the approved UTF-8 bytes without a trailing newline in `HUB_MEMORY_POLICY_JSON`
and their lowercase SHA-256 in `HUB_MEMORY_POLICY_SHA256`. Keep generated policy files out of the
source fingerprint. The policy command stages the bytes at
`validation/memory-policies/<sha256>.json` and checks any existing file before reuse. The CLI uses
the component policy schema named `fast` for both profiles. Supply the corresponding pair before
each invocation. Ordinary branch builds use the fast pair from the repository variables.

```sh
profile=fast
node scripts/memory-runtime.mjs --entry=policy --policy-kind=fast --profile="$profile" --out="validation/memory/$profile-stage.json"
policy="validation/memory-policies/$HUB_MEMORY_POLICY_SHA256.json"
node scripts/memory-runtime.mjs --entry=fast --profile="$profile" --policy="$policy" --policy-sha256="$HUB_MEMORY_POLICY_SHA256" --out="validation/memory/$profile-positive"
node scripts/memory-runtime.mjs --entry=negative --profile="$profile" --policy="$policy" --policy-sha256="$HUB_MEMORY_POLICY_SHA256" --controls=js,buffer,listener,timer,pin --out="validation/memory/$profile-negative"
```

Require a successful positive run. Every deliberate failure must identify the expected detector,
exit normally with code 1 and complete cleanup. The outer negative suite succeeds only after all
five controls agree.

### Deliver the reviewed policy for v0.6.0

After the exact-source fast policy trial passes, the independent memory reviewer signs the bytes
returned by `linuxFastSubject(source, policyBytes)` in `scripts/lib/linux-fast-review.mjs`. Obtain
`source` from `shippingSource(commit)`. The signed statement binds the commit, tree, source
fingerprint, policy byte count and digest. The reviewer must independently check calibration, stock
and all five detections for that exact policy.

Store only `reviews/memory/linux-fast.json` on `reviews/v060-fast-<full-commit>`. Its bytes are
`canonicalRecord({ policy, sha256, review })` with the original one-line JSON string, its lowercase
digest and the review object. Never commit the signing key. The tag job, the v0.6.0 Linux build on
`main` and Linux dispatch on `release/v060-qualified-*` fetch that data without checking it out,
verify the pinned memory reviewer, and supply both values to the existing runtime and positive fast
test. They stop on missing or invalid review data even if repository variables are present. The
Actions memory artifact retains the decision, bytes, digest and execution evidence. The separate
same-run installer and full-product decisions remain mandatory.

## Qualify the held products

`.github/workflows/qualify-products.yml` obtains the staged packages after independent installer
review. The standard and Mac jobs partition the nine product targets. Each target runs in normal and
forced GC modes, giving 18 independent calibration groups.

| Host               | Measured product                                                  |
| ------------------ | ----------------------------------------------------------------- |
| windows-latest x64 | Windows portable executable                                       |
| ubuntu-22.04 x64   | Linux folder from the tar archive and the AppImage, separately    |
| macos-15-intel     | Intel bundle from the draft ZIP                                   |
| macos-15           | Apple Silicon bundle from the draft ZIP                           |
| ubuntu-22.04 x64   | Web ZIP in Chromium, Firefox and WebKit with the shipping Gateway |
| ubuntu-22.04 x64   | Gateway archive driven through the shipping Web client            |

Record the actual runner image, OS, architecture, logical CPUs, memory and processor model. The
browser and Gateway cohorts cover their named Linux host. They do not establish equivalent results
on every desktop OS. Keep any additional platform or hardware claims separate.

For each group, run ten fresh jobs. Each job measures the same packages twice in sequence with 250
ms RSS sampling and with the observer disabled. Each observation has at least five minutes of warmup
across 12 cycles and thirty minutes of measurement across 100 cycles. Compare each process within
its own catalog state, using six warmups for the constant one-record state and three for each
growing state. The schedule includes four 33 MiB captures during measurement. It covers the 37
operation cases and eight viewer cases in `scripts/lib/shipping-workload.mjs`. Web storage must
observe a version change. Desktop storage must demonstrate a physical stale catalog rebuild across
exits. Assert owner cleanup, process identity and exit before acceptance.

Use a second OS process census to check each retained role and PID plus creation identity. The
controller and Gateway expose Node memory counters. Electron main exposes heap, external and RSS.
Its embedded ArrayBuffer counter can be unavailable. Record it as unavailable and test buffer growth
through external memory. Chromium and Electron renderers expose heap and RSS. Firefox and WebKit
renderer measurements and helper processes use RSS. Record the limitations of each measurement.
Never report an unavailable metric as zero. Normal GC performs no forced collection. Forced
diagnostics require collection acknowledgments from the measured runtimes. Keep their results and
budgets separate.

## Independent review and enforcement

1. Retrieve every original calibration ZIP by service ID. Compare size and digest with the hosted
   record. Reconcile the observer files, package identities, job names and times, source, runner,
   process roles, raw checkpoints, shutdown receipts and unobserved costs. Review all ten pairs.
2. For each `memory-review-<kind>-<mode>`, set a justified maximum delta and bytes-per-cycle slope
   for every supported metric and role. Sign the exact subject returned by
   `policySubject(report, ceilings)` in `scripts/lib/shipping-calibration.mjs`. The subject binds
   the report and resulting policy bytes. Commit only the decision containing `ceilings` and
   `review` to `reviews/memory/<kind>-<mode>.json` on the data branch `reviews/v060-<run-id>-1`.
3. Enforce that policy on a fresh complete sampled run. In separate owned runs, retain JavaScript
   objects, buffer storage, a listener, a timer and a registry pin. Verify the expected process,
   metric or owner count and failure, cleanup, normal exit and closure of each control. A leaked
   process, setup error or missing signal observation invalidates the evidence.
4. Review the actual positive and negative results using the original archives and the unsigned
   `product-review-<lane>` report. Sign the complete canonical report. Supply the decision as
   `reviews/memory/result-<lane>.json` on the same data branch. The six product receipts cover four
   native platforms, Web and Gateway. Each must reproduce its approved content on replay.
5. Keep all raw evidence for the [staged artifact checks](platform-artifact-gates.md). The publisher
   checks the recorded service metadata against live Jobs and Artifacts and verifies the final
   signatures and exact package hashes. A pilot, controlled failure or diagnostic collection alone
   confers no release authority.
