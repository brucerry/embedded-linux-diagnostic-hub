# Shipping Web and Gateway checks

The release workflow calls `.github/workflows/verify-website.yml`. The Web build, browser
observations, Gateway archive and [full-product measurements](memory-product-qualification.md) must
agree on the release source, run and attempt. Preserve the initial failures from any rehearsal. The
signed product receipts come from the publication run.

## Produce and select the Web ZIP

On the v0.6.0 tag the website job runs `node scripts/ci/ship-web.mjs build` on Ubuntu 22.04 x64. Use
the clean committed checkout with the pinned Node version and installed dependency lock. The source
reader inventories Git content, checks the package version and hashes the Node and Vite entry
points. The build uses the shipping Vite config, production mode and a portable relative base.
Ambient Node injection and Vite overrides invalidate it.

The owned builder observes spawn, PID, unsignalled exit with code zero, matching close, output pipes
and listener retirement. Capture bounded output hashes and the complete regular-file inventory.
Refuse links, special files, unsafe names and incomplete HTML or export-worker output. Compare every
encoded member with its source before accepting the ZIP. Recheck the source, builder and output
identity, then reopen the archive and checksum. Keep the original build record in the new
`validation/stock-web/` directory.

The subsequent `node scripts/ci/ship-web.mjs select` step resolves the actual running job from the
hosted Jobs API. It records the archive directory, producer context and observer identity in
`web-startup-selection.json`. The job key is `build`. Both the workflow job and the artifact must
belong to this exact run, attempt and source. Never derive a hosted job ID from a filename.

## Exercise the exact archive

`bash scripts/ci/ship-web-startup.sh` runs Chromium, Firefox and WebKit separately. Each gets a
fresh home, a private PID and network namespace, loopback only and an unprivileged observer.
Chromium keeps its sandbox. The observer checks the archive inputs and browser version, opens the
selected ZIP and retains startup and direct-browser records for that engine.

The namespace init waits for natural process retirement. Require the original observer identity, a
normal exit, matching browser exit and close, closed page and context, browser disconnection, server
closure and zero nonzero or signalled adopted exits. The namespace must contain only PID 1 in two
observations before launch and two after close. The final observations must arrive within 15 seconds
of the observer's exit. A missed deadline permanently disqualifies that run. A late observer
continues waiting for natural retirement. It cannot issue a successful witness.

Retain the ZIP, checksum, build record, selection and three files per browser in
`shipping-web-build`. The product workflow checks the original 13-member service archive against its
advertised digest and size. It checks the independently downloaded members and service job, then
replays the startup and retirement evidence through `scripts/lib/shipping-web-proof.mjs`.
`npm run test:portability` uses `HUB_OWNED_WEB_BUILD=1` on the release tag. Repeat the portable
browser checks with `HUB_WEB_GC_MODE=forced` and preserve both reports.

## Gateway archive and runtime

Build the versioned Gateway archive using `npm run package:gateway`, generate checksums, and retain
the archive in `Diagnostic-Hub-lab-gateway`. The packager projects the shipping lock. The stock
runtime harness checks the archive checksum and the contents of its extracted payload. Install the
staged dependencies with optional packages omitted and install scripts disabled. Verify the
installed SSH package and the actual entry point before starting the Gateway.

Use the staged Web client, a temporary loopback TLS endpoint and an authenticated synthetic SSH
target. Keep test credentials and private TLS material out of logs and retained evidence. Check
health, connection and session retirement, the socket census and the bounded attempt caches. Read
runtime counters through the local observer. Close the client, proxy, observer and SSH target. The
Gateway must handle normal shutdown and close with code zero and no signal. Rehash the archive after
closure. A forced cleanup cannot supply a passing result.

Each browser and the Gateway receive separate normal and forced GC measurements, policies and
retention controls. Both product receipts include the companion package identity. Review the actual
calibration archives before enforcement and the complete positive and negative outcomes before
sealing. The [publication gate](platform-artifact-gates.md) rechecks the original evidence and
signatures against the exact proposed uploads.

## Diagnostic entry points

The lower-level `scripts/produce-web-archive.mjs` accepts the scope, version, source commit, source
tree, run ID, attempt, job key and output directory. Its bounded build record alone describes only
archive production. For isolated browser diagnostics, provide an independently selected manifest and
a previously unused output directory under `validation/`.

```sh
HUB_FINAL_WEB_SELECTION=validation/web-startup-selection.json \
HUB_FINAL_WEB_OUTPUT=validation/web-startup-UNIQUE_NEW_LEAF \
node node_modules/@playwright/test/cli.js test --config=playwright.final-web.config.ts
```

This diagnostic command cannot create a signed release receipt. Keep the release workflow's source
checks, process-retirement observations and review steps enabled.
