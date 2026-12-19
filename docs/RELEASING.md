# Release procedure

## Shared feature parity before packaging

A green public build tests the code in this repository; it cannot detect a feature that was never ported. Before cutting a release:

1. Compare **user-visible behavior**, not directory trees. For each shared change, record the model or feature, picker/settings behavior, accepted inputs, submission and recovery paths, and applicable platforms. Mark each item *ported*, *already present*, or *intentionally different* with a reason. An unexplained omission blocks release.
2. Port only the reviewed product logic, tests and bilingual documentation onto a branch based on current **public** history. Preserve newer fixes and public-only behavior: native key vaults, local SQLite/media, configurable hosted backends, localization and supported provider alternatives. Do not merge unrelated histories, mirror a checkout, or import commit metadata, operational notes, deployment identifiers, machine paths, credentials or user content.
3. Review the public diff and verify the public checkout independently using the [development checks](en/development.md#verify-a-change). Exercise affected desktop and hosted paths with isolated data; run the public source/history and independent secret scans. Audit any packaged artifact too. A passing check in another edition does not count.
4. Record the public revision, check results and intentional differences in the release review. Report source parity separately from CI, packaged artifacts, actual installation and deployment. A source port does not publish a release or make a hosted change live.

## Windows signed release

The verification workflow builds Windows x64 on `windows-2022`, tests the shared workspace and an isolated Credential Manager entry, runs the packaged mocked generation/protected edit, then checks that the staging build is marked `distribution: unsigned-development` and that no Windows release archive was produced. Pull-request and branch runs upload only the unsigned staging folder as `prepared-windows-x64` for review. They must never publish an unsigned `.zip` or a release verification record.

A signed release runs only on a `v<version>` tag or `workflow_dispatch`. The release job requires these GitHub Actions secrets; missing secrets fail the job instead of publishing an unsigned archive:

- `WINDOWS_CERTIFICATE_PFX_BASE64`: base64-encoded Authenticode code-signing certificate PFX (EV preferred for SmartScreen reputation).
- `WINDOWS_CERTIFICATE_PASSWORD`: password for that PFX.
- `UPDATE_SIGNING_PRIVATE_KEY`: base64-encoded 32-byte Ed25519 private seed for the Windows update manifest. Its matching public key is tracked in `desktop/windows/Resources/UpdatePublicKey.txt` and embedded in the app.

Optional configuration: `WINDOWS_TIMESTAMP_URL` (RFC 3161 timestamp server, default `http://timestamp.digicert.com`), `BANANA_UPDATE_MANIFEST_DAYS` (1–365, default 90), `BANANA_MINIMUM_VERSION` (release metadata minimum, default `0.1.0`) and `BANANA_UPDATE_SEQUENCE` (workflow uses `github.run_number`; it must increase monotonically for rollback protection).

Provision the update signing key once with:

```sh
node scripts/generate-windows-update-key.mjs --public-key desktop/windows/Resources/UpdatePublicKey.txt
```

Commit the printed public key and store only `UPDATE_SIGNING_PRIVATE_KEY` in the repository secret. Do not commit, print in CI logs, paste into issues or include the private key in the app or release artifacts. Fork maintainers must generate their own key pair and certificate, use their own repository URLs/channel, and update the repository default in `desktop/shared/updateManifest.mjs` and `scripts/package-windows.mjs` if needed.

The external signing ceremony is implemented by `scripts/sign-windows-release.mjs`:

```sh
# Run on Windows x64 with the PFX and update key supplied through confined environment variables.
node scripts/package-windows.mjs
node scripts/sign-windows-release.mjs '.build/staging-windows/Banana Studio'
node scripts/verify-windows-release.mjs release-artifacts/<version>
```

The signer accepts only an `unsigned-development` staging app built from the clean current commit, signs `BananaStudio.exe` and the application's managed `BananaStudio*.dll` binaries with `signtool sign /fd sha256 /tr ... /td sha256`, verifies them with `signtool verify /pa /all`, and checks live Authenticode metadata via `Get-AuthenticodeSignature`: status `Valid`, consistent publisher subject/simple name/thumbprint, code-signing EKU `1.3.6.1.5.5.7.3.3`, timestamp present and inside the signer certificate validity. An unsigned, expired, mistimestamped or mismatched executable fails the ceremony. The pinned Node runtime keeps its official checksum-verified binary. Any temporary PFX file is removed on success and failure.

After signing, the script updates `release.json` to `distribution: signed-release`, re-runs the distribution privacy audit, creates `release-artifacts/<version>/Banana-Studio-<version>-windows-x64.zip`, and writes `windows-update-manifest.json`, detached `windows-update-manifest.json.sig` and `verification-windows-x64.json`. The manifest binds the exact archive name, GitHub URL, size and SHA-256 to version, monotonic sequence, minimum version, source commit, publication/expiry times and Authenticode publisher metadata for every signed file. The manifest bytes are signed with Ed25519; the signature file is checked against the tracked public key with expiry and schema validation. `scripts/verify-windows-release.mjs` is read-only: it re-verifies the signature, expiry, record fields and archive hash, and on Windows extracts the archive to a temporary directory, checks `release.json` and re-inspects the live `BananaStudio.exe` Authenticode signature. Never alter signed files or the archive after signing.

Windows update checking in the app (`desktop/server/update-check.mjs`) verifies the manifest signature with the embedded public key, rejects expired/future-dated manifests, lower versions, stale sequences and rollback state stored under `%LOCALAPPDATA%\Banana Studio\update-state.json`, rejects URL/name/size/SHA-256 mismatches, then downloads the archive and verifies it before extraction. It extracts only on Windows into `%LOCALAPPDATA%\Banana Studio\updates\<version>`, checks the payload's `release.json` and live Authenticode publisher/timestamp for all manifest-listed files, and writes monotonic state only after every check passes. Installation stays manual: the app shows the verified folder and the user quits and replaces the application folder. The gallery and Credential Manager keys remain outside the app folder. If no signed manifest is published or verification fails, the app rejects the update and offers a manual GitHub Releases download fallback; users must verify the published Authenticode signature and SHA-256 before using it. SHA-256 is supplemental and never replaces publisher verification. Legacy unsigned community archives must not be described as verified releases.

The archive includes the self-contained .NET application, pinned Node runtime, shared web/server build and sharp's installed runtime dependencies with licenses. No user data or provider key is included. CI runs the packaged native tests and signature/verification checks, but does not claim to perform interactive clipboard, keyboard, Library and image/video preview testing in a real Windows session; perform that manual acceptance test before attaching artifacts to a release. Test a downloaded archive from the verified source commit, confirm the Authenticode publisher in file properties and that `verification-windows-x64.json` matches the manifest, archive hash and commit. Document the WebView2 Runtime requirement. Test an actual older-to-newer update check, confirm rejected unsigned/tampered payloads are not extracted, and confirm the verified folder replaces the app without touching the gallery or keys.

Keep Mac assets and signed feeds on the latest release too; publishing a Windows-only latest release would interrupt the Mac update URL.

## macOS release procedure

Banana Studio supports community releases without Apple notarization, as well as optional Developer ID signed and notarized releases. Development builds disable updates and remain for local testing only. Community releases keep Sparkle's signed-feed and archive verification enabled.

Run the commands below from the repository root. See the [developer setup and verification guide](en/development.md), [web deployment tutorial](en/deploy.md) and [security policy](../SECURITY.md) for workspace configuration and data boundaries.

## Maintainer setup

The Sparkle Ed25519 private key is a Keychain entry under account `banana-studio`. Only its public key is tracked in `desktop/macos/Resources/SparklePublicKey.txt`. Keep this key secure and backed up outside the repository. Do not regenerate it for routine releases. Without Apple Developer ID, losing this key requires a new manual download rather than an automatic signing-key rotation. See [Sparkle's key management documentation](https://sparkle-project.org/documentation/).

Community releases need no Apple Developer membership, Developer ID certificate or notarization profile. macOS may ask the maintainer to allow the pinned Sparkle signing tool to use the update key in Keychain. This grants signing access to the update key, not to provider API keys.

Fork maintainers must use their own bundle identifier, Keychain service, Sparkle key pair and release repository. Update the feed/download URLs in the packaging/signing scripts and the repository default in `scripts/release-signatures.mjs`. A copy of this repository's public key cannot sign updates.

## Build and verify

Build from a clean committed revision. Increment the package version and choose a positive `BANANA_BUILD_NUMBER` greater than previous releases. Build separately on each supported Mac architecture. The packager rejects a runtime for the wrong architecture and records its source commit in the app.

Run the tests, type checks, web/backend builds, Swift tests, isolated database tests and source/history/independent secret scans listed in the developer guide and CI. First package a development app and run:

```sh
node scripts/test-local-generation.mjs '.build/staging/Banana Studio.app'
node scripts/test-update-signatures.mjs
```

These use synthetic images and an ephemeral in-memory update key. They call no paid AI provider, never read the maintainer's signing key and prove neither Apple's approval nor a real update installation. The generation test checks the packaged local queue, SQLite gallery and native codec, including exact source pixels outside an edit mask. The signature test checks the pinned Sparkle tools, an independent public-key verifier, tamper rejection and rejection of development builds as releases.

Download and verify the pinned official Node runtime, then package a community release:

```sh
node scripts/fetch-node-runtime.mjs
BANANA_NODE_RUNTIME="$PWD/.build/node-runtime/bin/node" \
BANANA_BUILD_NUMBER=2 \
node scripts/package-macos.mjs --community
```

Use the next build number for future releases. This signs the executables locally, verifies the app bundle, audits every bundled file, signs the update archive/feed with the Keychain key and writes architecture-specific verification records under ignored `release-artifacts/<version>/`. No Apple validation is requested. The scripts stop on failed checks.

CI can prepare a community app without any private signing material:

```sh
BANANA_NODE_RUNTIME="$PWD/.build/node-runtime/bin/node" \
BANANA_BUILD_NUMBER=2 \
node scripts/package-macos.mjs --community --prepare
```

A prepared app is not ready to publish: it still lacks signed update artifacts. On the maintainer's Mac, finish using the same clean source commit:

```sh
node scripts/sign-macos-release.mjs '/absolute/path/to/Banana Studio.app' --community
```

The final signer reads the app's architecture, so a CI-built Intel app can also be signed on an Apple silicon maintainer Mac. The app's source commit must match the checkout. Do not alter the bundle after final signing.

Recheck completed artifacts without Keychain access:

```sh
node scripts/verify-macos-release.mjs release-artifacts/0.1.0 arm64
```

Use the actual version and architecture. This verifies signatures, exact download URL/version/build/architecture/source-commit link and SHA-256 hashes in `verification-<architecture>.json`. Community records must say `distribution: community` and `notarization: NotRequested`. The command is read-only and does not replace actual installation/update tests.

## Installation and update gate

Test a downloaded community archive through macOS's app-specific **Open Anyway** flow. Move the app to Applications before launching. Never instruct users to disable Gatekeeper or SIP. See [Apple's instructions](https://support.apple.com/102445). Developer ID and notarized builds can use the usual approved-app path instead.

Verify first launch, Keychain save/remove, reference uploads and the local gallery with a tester's own provider account. Keep the app open during jobs; minimizing is fine. A dispatched OpenAI request interrupted by a quit/crash is retained but never automatically submitted again because it could charge twice.

Run an actual older-to-newer Sparkle update. Confirm the new build launches and the same local gallery and saved Keychain entries remain accessible. macOS may require renewed Keychain access for an ad hoc signed version. Check modified archives/feeds are rejected. Do not publish test feeds, profile data, signing keys or fixtures.

## Publish

Create a GitHub release `v<version>` at the tested source commit. Label community releases clearly as **not notarized by Apple**. Attach only the tested archive, matching signed `appcast-arm64.xml` / `appcast-x64.xml` and corresponding reviewed verification records. Do not upload environment files, databases, user media, test outputs, certificates, signing keys or local logs. Keep assets for every supported architecture on the latest release. Download the actual public assets into a version-named directory and rerun verification, then verify the public update path.

## Optional Apple-notarized release

For the notarized path, install a valid Developer ID Application certificate and private key in Keychain and store a notarization profile with `xcrun notarytool store-credentials`. Enter Apple credentials interactively, never in source, shell history or chat. Run packaging without `--community`, setting `BANANA_SIGNING_IDENTITY` and `BANANA_NOTARY_PROFILE` to their non-secret names. This path also notarizes, staples and checks Gatekeeper; its record must say `distribution: notarized` and `notarization: Accepted`.

Follow [Sparkle's publishing guide](https://sparkle-project.org/documentation/publishing/) when changing feed structure or signing policy.
