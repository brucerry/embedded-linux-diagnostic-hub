# Final platform and artifact gates

Only a version-matching tag push can publish a release. Run the v0.6.0 workflow at attempt 1 on the
frozen candidate. Every required result must refer to that commit, its tree, the same workflow run
and attempt, and the actual packages in that run. A failed, skipped or incomplete required case
blocks publication. A branch rehearsal can diagnose a problem but cannot qualify a later tag run.

## Catalog and order of work

The pre-v0.6 catalog has 24 files. The v0.6.0 catalog adds the Windows x64 Setup executable, its
SHA-256 checksum and its `.info.json` descriptor. The descriptor binds the package version, commit,
size, digest and internal payload manifest. It has no extra checksum asset. Use
`scripts/lib/release-assets.mjs` and `scripts/lib/windows-setup-release.mjs` for the exact inventory
and descriptor schema. The Windows packager compares the selected application against its local
`dist-electron/main.cjs` and `dist-electron/preload.cjs` before packaging.

1. Verify the release version. Build the Windows, Linux, Web and Gateway packages. Run the Linux
   fast gate with the signed policy for the exact commit. Build both Mac ZIPs on their native
   runners and hold them on the new unpublished draft. Mac binary ZIPs stay off Actions artifact
   storage.
2. Run the installer workflows and reconstruct four unsigned case reports. An independent reviewer
   checks the raw records and exact archive identities. Only a verified signature allows sealing.
3. Collect fresh [product measurements](memory-product-qualification.md) using the packages held for
   publication. Review budgets, enforce them and independently review actual results.
4. Run the four native consumers and the Web and Gateway consumers. Reopen retained evidence and
   rehash the proposed uploads in the publication job. The publication command checks the complete
   draft inventory, remote tag target and retained receipts again before making the release public.
5. Once public, `published-assets` downloads the exact tag anonymously and checks all 27 assets,
   including source, metadata and checksums. Both Mac runners then check the public install command.
   Record any download failure separately from the results observed before publication.

## Creating the private draft

The draft job first checks that the release tag has no existing release or draft. It requests an
empty, unpublished release from GitHub. If GitHub explicitly denies the integration permission to
create the draft (HTTP 403) without a rate-limit signal, the job can wait up to 15 minutes for the
repository owner to supply a new empty draft. No maintainer credential is shared with the runner. A
denial never satisfies a release gate.

Only act when the **Await a new empty draft from a release maintainer** step is running in the first
tag-push attempt of `release.yml` in `brucerry/embedded-linux-diagnostic-hub`. Check the remote tag,
exact source commit and run ID. Confirm that no release or draft for the tag exists. Create one
empty draft with the title and tag `v0.6.0`, `target_commitish` set to the full commit SHA, `draft`
set to true and `prerelease` set to false. Use this exact body with the full commit and numeric run
ID substituted and no trailing newline.

```text
Diagnostic Hub guarded draft; source=<commit>; tag=v0.6.0; run=<run-id>; attempt=1
```

Do not attach assets or publish from the maintainer session. The job checks the authenticated
listing and release ID, rejects preloaded assets, and verifies anonymous denial against a public
control before either Mac build can start. The ID must be absent from the initial release listing.
For a maintainer-supplied draft, the author must be the repository owner. All subsequent draft
operations check the confirmed ID and the same source and run marker. The workflow alone stages
packages and publishes after all required checks.

## Required installer qualification inputs

The workflow `seal-installers.yml` collects the exact package records and raw observations from
`qualify-windows-installer.yml`, `qualify-linux-installer.yml` and `macos-release.yml`. The standard
path requires 44 cases.

| Lane         | Package or installation             | Required cases |
| ------------ | ----------------------------------- | -------------: |
| win32-x64    | Windows NSIS Setup                  |              8 |
| linux-x64    | Managed folder and managed AppImage |   9 per layout |
| darwin-x64   | Intel Mac ZIP and helper            |              9 |
| darwin-arm64 | Apple Silicon Mac ZIP and helper    |              9 |

Each path exercises fresh installation, refusal while busy, repair, update from a distinct version,
interrupted recovery, profile and report preservation, owned integrations and removal. Linux and Mac
also require offline launch. **Windows Setup offline-launch evidence is optional for all releases.**
If supplied, it must validate. No manual result replaces a required check.

For Linux, independently verify both managed layouts. Check the actual installed payload before and
after update, process retirement and removal of the private AppImage extraction directory. Run the
GNOME distribution matrix on the staged image. For Mac, check the exact installed bundle, normal
exit and recorded process lineage, including the native interrupted-repair observation.

`scripts/ci/assemble-installer.mjs prepare` replays the native records, creates a version 2
`native-installer-lifecycle` report and reconstructs it again from the retained files. Inspect
`installer-review-<lane>/review-input.json` and every file it references. Verify the version, source
commit and tree, run, attempt, observer identity, package hashes, command records, observations and
closure. The decision covers the exact bytes of the unsigned report.

Place the signed decision in `reviews/installer/<lane>.json` on the data-only branch
`reviews/v060-<run-id>-1`. Only the independent reviewer holds the signing key. The workflow reads
the data through the GitHub API, verifies the pinned reviewer and subject, reruns the proof and
uploads `installer-qualification-<lane>`. The native consumer reads
`validation/installers/<lane>.json` unless `HUB_INSTALLER_QUALIFICATION` selects another path. A
claimed passing status, a name and a timestamp alone cannot authorize the result.

### Mac shipping payload identity

The packager compares the input bundle with a fresh `ditto` round trip of the shipping ZIP. It
rehashes the ZIP and writes `payloadIdentity` into the architecture-specific build metadata. The
digest covers the canonical paths, file data, modes and link targets. The record includes entry,
file and byte counts and the executable and ASAR hashes. The current package must supply this
binding before installation. Verify a prior binding when present and retain historical records in
their original format.

The installer records installed payload samples with the case, source and archive identity. Compare
the installed executable and ASAR with the build metadata and the actual installed paths. Keep the
two-line install marker for the final readback. These checks bind the observed files to the version
and archive. They do not establish publisher authentication or custody of future reads.

## Native and product consumers

The following commands run inside the corresponding jobs of `.github/workflows/release.yml`. Each
native consumer requires its matching OS and architecture, clean checkout, actual package, installer
receipt, product receipt and referenced evidence.

```sh
node scripts/staged-artifact-gate.mjs consume win32-x64
xvfb-run -a node scripts/staged-artifact-gate.mjs consume linux-x64
node scripts/staged-artifact-gate.mjs consume darwin-x64
node scripts/staged-artifact-gate.mjs consume darwin-arm64
node scripts/staged-artifact-gate.mjs verify-producers
node scripts/staged-artifact-gate.mjs verify
```

Windows consumes the actual portable EXE. Linux consumes the AppImage and complete extracted
archive. Mac consumes the installer helper result. Record the running executable and ASAR hashes,
Electron, Node and Chromium versions, separated renderer contexts, absence of page Node globals and
the observed renderer sandbox. The Linux sandbox check reads `NoNewPrivs` and `Seccomp`. The desktop
tests use authenticated loopback SSH and synthetic serial data. Hardware devices need separate
qualification.

The Web and Gateway consumers validate the
[shipping archive observations](web-gateway-release-producers.md) and the same-run full-product
results. Every consumer must replay its evidence at ingestion and at publication. Each command must
finish with the expected exit and closure evidence. Logs are bounded to 16 MiB per command. Outputs
live under `validation/platform/` or `HUB_PLATFORM_EVIDENCE`.

## Retained evidence and failure handling

`readBoundedJSON` defaults to 1 MiB. Native runtime identity reads use 64 KiB. Use one regular,
single-link descriptor and compare device, inode, mode, size, modification/change times and the
final pathname. A read accepts at most the original size plus one growth-detection byte. Reject
short reads, growth, replacement, invalid UTF-8 or JSON and unacknowledged close. Retain both
primary and close failures. Recheck the evidence at each trust boundary.

Preserve the first failure and its artifacts. A changed source requires new calibration and
independent review. A new publication run requires fresh package-bound receipts. A draft, an
uploaded package, or an earlier rehearsal grants no publication approval.
