# Security

Report vulnerabilities through GitHub's private vulnerability reporting feature. Do not post keys, signed media URLs, database exports, screenshots of private galleries or user prompts in public issues.

## Data boundaries

The repository ships with no configured workspace, provider credentials, user accounts, saved people, reference photos or generated media. It starts a new installation; it is not an export of a production system or its Git history.

The self-hosted web app keeps provider keys and the Supabase service-role key on its server. Its public runtime configuration contains only the owner's Supabase origin and publishable key. Access requires a verified identity and an active invitation. Registration never grants admin access. The owner deliberately bootstraps the first administrator from the database console.

The macOS app stores provider keys in macOS Keychain. Its SQLite database and media live in the current user's Application Support directory with private file permissions. The app's bundled server listens only on loopback, on a random port, and requires an HttpOnly launch credential. The web interface receives configuration status, never provider keys. Host and origin checks reject cross-site writes and DNS rebinding.

The Windows app stores provider keys in Windows Credential Manager and keeps its SQLite/media workspace under the current user's Local AppData. It uses the same loopback authentication and shared server. Its WebView2 profile is separate from the system browser. Native messages accept only local-origin key-dialog/quit commands; external pages are opened in the user's browser. The Windows community archive is unsigned and updates are manual; SHA-256 verification detects a mismatched archive but is not an Authenticode publisher signature. Do not disable SmartScreen or other system-wide protection.

AI features require network access. Prompts and selected references are sent to the provider chosen for that task. Local images are encoded for OpenAI requests. fal.ai and EvoLink video/image references may be uploaded to those providers' temporary file services; these can return bearer-like public URLs. Provider retention and billing policies apply. YouTube features contact Google. Sparkle checks for updates on GitHub. There is no analytics or first-party gallery sync in the desktop app.

Local files are not database-encrypted; protect your OS account and backups with FileVault or Windows device encryption/BitLocker. Deleting a local file does not recall copies already sent to a provider or downloaded elsewhere.

## Usage data and retention

In a hosted workspace, `usage_logs` stores the account ID, action, model, image count, estimated cost, creation time and, when supplied, up to 500 characters of prompt text plus a SHA-256 prompt digest and a prompt-redaction timestamp. The records exist to show billing totals, enforce monthly spending limits and let administrators review usage; prompt text is never needed for those totals. Prompt excerpts are automatically removed after 30 days, and raw usage rows are deleted after 400 days. Before deletion, only daily per-model totals (request count, image count, known cost and unknown-cost count) are kept in a private aggregate table. The hosted scheduled job `/api/usage-retention-sweep` runs daily and uses the service role; retention periods can be changed with the server-only `USAGE_PROMPT_RETENTION_DAYS`, `USAGE_RAW_RETENTION_DAYS` and `PROVIDER_TASK_RETENTION_DAYS` variables.

`provider_tasks` holds the provider, task ID, account ID and creation time used to verify task ownership and authorize saved media. It stores no prompt text. Task records without a saved generation reference are deleted after 365 days; referenced records remain while the generation exists.

Signed-in account owners can remove prompt text from all of their own usage records immediately from **AI settings → Usage data and retention**. This keeps billing totals, model counts and dates unchanged and cannot read or change another account's records. Only administrators can delete usage rows outright. In the desktop app the same anonymization control clears prompt text from the local SQLite workspace; local usage records remain on the device until the user anonymizes them or deletes the workspace.

## Releases

Release artifacts must pass source, history, bundle and independent secret scans. Community releases deliberately use local ad hoc code signatures and do not provide Apple Developer ID signing or notarization. Users approve the app through macOS Privacy & Security on first launch. The application does not disable Gatekeeper, SIP or system-wide protections. The optional notarized distribution path still requires Developer ID, notarization and stapling.

Both distribution paths require Sparkle archives and the feed to be signed using the separate Ed25519 key stored in the maintainer's Keychain. Unsigned or changed update payloads must be rejected before extraction. Private signing material must never be committed, included in an app, or printed in CI logs. Apple notarization is not claimed for community builds; the verification record explicitly says `NotRequested`.

Development builds are for local testing and are not official distribution artifacts. A successful build does not prove a release has been signed, published or tested through the update flow.
