# Build, deployment and releases

## Local builds

Install Node.js 24 and npm for development and packaging. Build the shared app, website and gateway:

```sh
npm ci
npm run build
npm start
npm run build:web
npm run package:gateway
npm run package:web
npm run package:launchers
```

Package on the intended client platform, then generate checksums with `npm run checksums`. Release
validation requires matching app, web, gateway and launcher assets with source identity. Historical
releases may contain retired companion ZIPs; current builds use native window behavior.

Run package verifiers and the standalone Windows setup producer from the repository root with
matching local `dist-electron/main.cjs` and `dist-electron/preload.cjs` build outputs. Both files
are compared byte-for-byte with the selected package; retain or reproduce the outputs for that
package. The setup producer rejects missing or mismatched outputs before descriptor publication or
compiler submission and does not rebuild automatically. External cloud build evidence does not
populate these local paths. This scoped build-byte comparison does not authenticate the publisher or
replace native runtime, installer and exact-artifact acceptance.

### Windows

```sh
npm run package:win
npm run verify:package
```

Qualify the actual portable executable on Windows. The output is one `release/Diagnostic-Hub.exe`;
users do not need `win-unpacked/` or Node.js. Its manifest requests user privileges. Optional
signing must be checked on Windows; an unsigned build can show a publisher warning. Per-user
extraction and trusted SSH storage require writable host directories.

Run `npm run package:win-setup` on native Windows x64 with the MSVC x64 build tools and Windows SDK
installed. Setup builds its read-only native helper, records it in the payload manifest, and
verifies its bytes before running it.

### Linux

```sh
npm run package:linux
npm run verify:linux
```

Distribute the x86_64 AppImage or portable archive. The helper extracts the AppImage without FUSE or
administrator launch. Compatible glibc, graphical desktop libraries and normal sandbox support
remain required. Missing Ubuntu/Debian packages use an explicit installation prompt; installing
system packages can require `sudo`. CI includes the seven-case GNOME compositor matrix. See
[download and prerequisite handling](downloads.md).

### macOS

Native Mac packaging on the matching architecture (Node.js 24, for development/CI). The
icon-generation step below also requires the Chromium browser matching the locked Playwright
version; `npm ci` alone does not establish that it is available. The shared Mac build action
prepares Chromium before running this step. These are build prerequisites: install or run the
browser only where browser installation and execution are permitted.

```sh
npm ci
npm run build
node scripts/generate-macos-icon.mjs
npx electron-builder --mac dir --arm64 --publish never --config.mac.identity=- --config.mac.hardenedRuntime=false --config.mac.icon=release/macos-icon.png
node scripts/package-macos.mjs "release/mac-arm64/Diagnostic Hub.app" arm64
```

For Intel use `--x64`, `release/mac` and `x64`. The configured runtime minimum is macOS 13.0.0;
packaging does not qualify every supported older Mac. CI additionally runs installer controls,
packaged SSH checks and 100 native cycles before distribution.

Native x64 and arm64 distributions contain complete app ZIPs, sidecars and
`macos-build-info-<arch>.json` recording minimum OS, source, ASAR hash and ad-hoc signature status.
Keep each app bundle intact. Developer ID signing, notarization, browser quarantine and physical or
managed Mac acceptance are separate from native CI qualification.

### Unsigned Linux/WSL cross-build

```sh
npm run build
npm run build:web
npx electron-builder --win portable --x64 -c.win.signExecutable=false -c.portable.useZip=true --publish never
npm run verify:package
npm run checksums
```

This preserves icons/metadata but does not replace a Windows runtime test. In WSL, use native
Windows PowerShell to run the packaged checks from [the development guide](development.md).

## Workflow structure

| File                                                 | Responsibility                                                                                           |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `.github/workflows/verify-website.yml`               | Reusable Linux formatting, types, unit/SSH and browser verification; website and gateway build artifacts |
| `.github/workflows/github-pages.yml`                 | PR/main/manual website checks; deployment only on `main` after verification                              |
| `.github/workflows/windows-portable.yml`             | PR/main/manual and reusable Windows checks; package, inspect and run the actual portable executable      |
| `.github/workflows/linux-portable.yml`               | Ubuntu 22.04 x64 build; inspect AppImage/archive, run packaged SSH tests with sandboxing enabled         |
| `.github/workflows/macos-qualification.yml`          | PR/main/manual qualification on native Intel and Apple Silicon runners                                   |
| `.github/workflows/macos-release.yml`                | Source-bound native Mac bundle, installer and runtime qualification for releases                         |
| `.github/workflows/macos-published-verification.yml` | Read-only public download/helper and installed-app verification on both Mac architectures                |
| `.github/workflows/release.yml`                      | Version tag validation; invoke all verified builds; verify asset checksums and publish Releases          |

The shared `.github/actions/macos-build` action qualifies both native architectures on main and in
`.github/workflows/macos-release.yml`, without storing app bundles in Actions artifacts or caches.
Failed browser tests retain their traces and geometry for three days. Mac jobs produce complete
bundles with `scripts/package-macos.mjs`, roundtrip verify them and exercise the helper before
packaged SSH and 100 native cycles.

Each release publishes the exact Windows, Linux and Mac artifacts tested by their build jobs,
without rebuilding in the publish job. New-draft creation, native Mac staging and final publishing
have scoped `contents: write` with the existing job token; main Mac jobs remain read-only. Pages
deployment has its own `pages: write` and `id-token: write`. PR runs do not publish or deploy. Build
artifacts are available from Actions even without a release tag.

## One-time repository setup

1. Enable Actions and choose **Settings → Pages → Build and deployment → Source → GitHub Actions**.
   Review the `github-pages` environment so only `main` can deploy.
2. Optionally configure signing secrets `WINDOWS_CSC_LINK` (the certificate accepted by
   electron-builder) and `WINDOWS_CSC_KEY_PASSWORD`. Store signing material in secrets, never the
   repository. A configured certificate must produce a valid signature or the Windows job fails.
3. Allow release publication by the workflow's scoped `GITHUB_TOKEN`. Repository/organization
   policies must permit the requested permissions. Restrict release tag creation to maintainers.
4. Deploy the gateway separately following [gateway.md](gateway.md), with a random team token, exact
   website origin, target allowlist and trusted device fingerprints.

The Pages URL is `https://brucerry.github.io/embedded-linux-diagnostic-hub/`. Production gateway
URLs must use HTTPS. Website and desktop assets share the renderer, but only the desktop works
offline.

## Publish a release

After source changes have been committed, reviewed and pushed:

1. Set the intended semantic version in `package.json`, synchronize `package-lock.json` with
   `npm install --package-lock-only`, and record validation/known limitations.
2. Wait for main-branch checks to pass. Tag the reviewed commit with the exact manifest version:

    ```sh
    git tag -a v0.2.0-rc.1 -m "Diagnostic Hub v0.2.0-rc.1"
    git push origin v0.2.0-rc.1
    ```

3. The release workflow creates a source-bound **unpublished** draft, repeats website, Windows,
   Linux/seven GNOME and both native Mac qualifications, and checks anonymous draft/API/asset
   denial. Mac bytes are staged privately using release assets rather than additional Actions
   storage. Any gate failure leaves the draft unpublished. After all gates and complete validation
   it publishes `Diagnostic-Hub.exe`, Linux AppImage/archive, portable website ZIP, gateway archive,
   download helpers (including `download-run-macos.sh`), both complete Mac ZIPs and their SHA-256
   checksums. Releases below the `0.6.0-0` version boundary retain the original 24-file catalog: ten
   payloads, ten sidecars and four manifests. Starting with v0.6.0 prereleases, the source catalog
   additionally requires `Diagnostic-Hub-Windows-x64-Setup.exe`, its `.sha256` sidecar and its
   `.info.json` descriptor: 27 files, comprising eleven payloads, eleven sidecars and five metadata
   files. This version-derived catalog does not mean the development candidate is published or its
   setup qualified; see [Windows setup status](windows-setup.md) and
   [artifact gates](platform-artifact-gates.md). `build-info.json`, `linux-build-info.json` and both
   Mac manifests identify the source commit, architecture and Windows signing status; the setup
   descriptor also binds its payload identity. Versions with prerelease suffixes are marked
   prereleases; a plain version tag publishes an official release. Release notes identify unsigned
   engineering builds explicitly.
4. Dependent native Mac jobs test the actual published one-line command, normal launch, source,
   architecture, renderer bridge, running-app refusal and downloaded packaged SSH behavior. These
   command-line checks do not establish Safari quarantine or physical/managed Mac acceptance.
   Inspect the Release assets and test downloaded packages on the intended Windows, Mac and Linux
   desktops, including Ubuntu 22.04. Review [production qualification](production.md) before
   declaring production readiness.

A mismatched tag fails before packaging. Asset checksum/commit mismatches fail before publication.
Existing release versions are not overwritten; use a new version for corrected builds. If
publication fails, investigate before retrying and check whether GitHub already created the release.

## Release notes

The publish job checks out the full history and reads the paginated GitHub Releases API. It uses
**the most recently published release**, including prereleases, as the baseline; drafts and
unreleased Git tags are excluded. Every commit in `previous-release..new-tag` appears on the new
GitHub Release page, including direct commits, branch commits and merge commits. The generated notes
group conventional commit subjects, link each commit and include the full comparison URL. With no
previous release, the notes cover the history through the release tag.

Use informative commit subjects such as `feat: add smart update recovery`,
`fix: retain SSH after RAM reset`, or `docs: explain update modes`. Add concise user-facing
highlights and validation limits in `docs/releases/<tag>.txt` when useful (legacy `.md` notes remain
supported); the workflow combines them with package/signing information and the complete commit
list. It fails if the published baseline is missing from the checkout or is not an ancestor of the
new tag, rather than publishing an incomplete comparison. Publication is serialized so overlapping
tag runs do not race when selecting the baseline.

A normal branch push runs verification and Pages deployment. A version-tag push also builds and
publishes a Release with these notes. Commit the version and highlights before creating the tag. Do
not move an already-published tag. Earlier releases, assets, tags and recovery evidence remain
historical records.

## Immutable v0.4.0 publication recovery

The first v0.4.0 tag run qualified all Windows/Linux/seven GNOME/website builds and both native Mac
bundles, installers, SSH checks and 100 cycles. Staging then failed because the REST tag-name
endpoint exposes published releases, not unpublished drafts. The tag and private draft are
preserved.

Corrected release tooling discovers the draft through authenticated paginated listing, then reads
its stable release ID before every mutation. Tag/source/ownership/draft guards and anonymous
actual-ID/asset denial remain mandatory. A public published-release JSON control must also
return 200. The published-only tag endpoint is not used as draft-privacy evidence. Only confirmed
rate-limit responses may wait for their documented reset/Retry-After within bounded attempts and
time; ambiguous responses fail closed. It never modifies an existing published release or
substitutes a new app commit behind an old tag.

The one-time release-recovery workflow checks the original run and artifact source, requires all 13
main gates for the corrected operational commit and checks native qualification run 38348257545. It
reuses all six already uploaded Mac asset IDs, sizes and digests, rechecks sidecars/manifests,
compiles immutable source for ASAR byte comparison, and repeats bundle/signature/installer/SSH/100
cycles on both native Macs without repackaging or uploading replacement Mac files. Metadata privacy
runs centrally with an actual release-ID probe and public positive control; native readers retain
anonymous checks of actual asset URLs. It reads the already tested Windows/Linux/web artifacts from
the original run. Only recovery checks and publication gain per-job Actions read access for that
evidence/artifact retrieval; approved Contents write remains limited by source-owned draft guards.
No account setting, persistent credential or new Mac Actions artifact/cache is added. It then
repeats complete 24-file validation, publishes the same draft and runs both real published-command
checks. App source and release-tooling source are logged separately.

The initial v0.4.0 postpublication harness failed at TypeScript transformation because top-level
await was incompatible with this CommonJS package. Its corrected async entry point preserves all
assertions/deadlines. The read-only published-Mac verification workflow checks the immutable
consumer source and exercises actual public downloads/launch/installed SSH on both standard native
runners, without building, replacing or republishing any release file. The original failed test jobs
remain historical evidence.

## Published-release workflow audits

The `Publish verified release` workflow retains all new-tag publication gates. A main push affecting
its audit tooling or a manual `published_tag` request runs explicitly named read-only audit jobs;
publication entry runs only on tag pushes. The audit verifies the complete public catalog, API and
downloaded digests, sidecars, source manifests, exact tag helper bytes and generated source notes,
then both native public-command/installed SSH checks. These jobs use Contents read, no release
mutation calls, app rebuilding/packaging or new Mac artifact/cache storage. An empty tag audits
latest stable and exercises the documented latest-release command. An explicit published tag
resolves its own source and exercises that tag's helper with `--version`, so historical checks
remain valid after a newer release. Explicit published prereleases are allowed; default latest
verification requires a stable release. Selected releases must include the Mac-capable full catalog.

README separates latest release availability, release workflow health and published Mac
verification. A successful read-only run reports current verification, without changing the failed
original v0.4.0 publication run 38342913511. Recovery publication 38352448204 and subsequent
corrected public checks remain separate historical records. Releases and tags are preserved by this
workflow's policy and guards; this does not claim GitHub-enforced immutable-release settings.

The version-neutral `Verify published Mac commands` workflow uses the same validated tag/source
resolution and supports manual or reusable invocation with optional `published_tag`. Its README
badge continues to report real workflow results. The original v0.4.0 recovery remains a clearly
labeled, manual-only historical capability pinned to its original source/gate evidence; it is not a
current release verifier and never auto-runs on main changes.

## Maintenance

Update Pages through reviewed `main` changes; use a new version tag for desktop updates.

- Portable Windows EXE: verified in-app download and handoff, with per-user storage and no
  elevation.
- Portable Linux AppImage: verified in-app download and handoff, retaining the durable AppImage
  path.
- Installed Windows: automatic handoff is refused. Use verified setup for Update or Repair; see
  [Windows setup](windows-setup.md). This source contract does not establish native qualification.
- Mac: verified manual bundle replacement with the installer helper after quitting the app; in-app
  automatic installation is unsupported. See [Mac maintenance](macos-qualification.md).

Portable Windows and Linux in-app updates include prereleases by default and verify the published
SHA-256 checksum. Their report choices are:

| Update choice                | Report behavior after restart                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Cancel update                | Keep the current connection, live updates and RAM data unchanged.                                               |
| Update without saving        | Start with empty RAM; do not create a report backup. Older saved files and trusted fingerprints remain.         |
| Save report & update         | Save the latest report in `update-reports`, then start empty. The backup path is shown for manual import.       |
| Save, update & reopen report | Save the report and automatically import it as historical evidence, with live updates off and SSH disconnected. |

If no report exists, every update mode starts empty. Starting an update pauses live collection,
waits for active collection to finish, disconnects SSH and blocks new connections throughout the
transaction. A backup failure prevents download/restart; a failed download keeps a completed backup
and leaves SSH disconnected for an explicit retry. Cancel before starting changes nothing. The
native process owns the transaction; the renderer cannot supply executable or backup paths. Report
backups use the normal bounded JSON report format and exclude connection credentials. Graph history
is held in RAM and is not part of the saved report. Recovery markers are acknowledged only after
loading; backup files remain available for later manual import.

The original executable is retained: future launches should use the downloaded version or a manually
replaced portable executable. No update check runs at startup. Linux AppImage launches use
extraction to avoid requiring FUSE. The red RAM reset control retains SSH, waits for collection,
clears the current snapshot/history and resumes live updates only if previously enabled.

CI prepares the gateway package but does not install it on the lab server. Follow the gateway guide
for server updates and token/pin rotation. Keep long validation history out of the README.

References:
[GitHub custom Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages),
[reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows),
[GitHub CLI release creation](https://cli.github.com/manual/gh_release_create).

Release pages follow [the four-section template](release-note-template.md). Names equal the tag; the
generator includes every commit since the previous published release and preserves caveats within
Description or Changes.
