# Cloud Storage

Cloud Storage is a personal file storage application built with Express, EJS, Passport, PostgreSQL and Prisma. Accounts use database sessions. Users can organize files in folders, preview selected and stored files, view file details and download their own files.

At phone and tablet widths (up to 1024 px), the three-bar account menu shows the signed-in email and Log out action. It closes with Escape or an outside click. The header's Night mode / Day mode button saves the theme in the browser and initially follows the device preference. Theme storage is optional, so blocked browser storage does not prevent using the controls.

After choosing a file, click Preview selected file to open a near-full-screen dialog before uploading. File details include a Preview file button that retrieves bytes through an ownership-protected route and opens the same dialog. Close it with the Close preview button, Escape, or the backdrop. Previews support PDF, JPEG, PNG and TXT. Text is rendered as plain text and limited to the first 100,000 bytes. PDFs use the browser's built-in viewer, with a link to open the preview in a new tab. A file that cannot be rendered shows a preview error. Existing upload validation still checks extensions and reported MIME types.

## Local setup

Use Node 22.13.0 or a compatible Node 22 release and PostgreSQL. In PowerShell, install dependencies.

```powershell
npm.cmd ci
```

For a new checkout, create `.env` using `.env.example` as a reference. Set the database connection, a random session secret, and `APP_ORIGIN=http://localhost:3000`. Then generate the Prisma client, apply migrations and start the app.

```powershell
npx.cmd prisma generate
npx.cmd prisma migrate deploy
npm.cmd run dev
```

The client is generated into `src/generated/prisma` with TypeScript imports. The existing Node start commands use `--experimental-strip-types`.

## Private Supabase Storage

1. Create or select a Supabase project. Choose the Free plan if working within the free allowance. Record the database password in your password manager for the later database deployment.
2. Under Storage, create a bucket named `file-uploader`. Keep the bucket private. Set its size limit to at least 10,000,000 bytes so it accommodates the application's limit. Restrict allowed MIME types to `application/pdf`, `image/jpeg`, `image/png` and `text/plain`.
3. Obtain the project URL and a server secret key from the project settings. Save them directly in the local `.env` as `SUPABASE_URL` and `SUPABASE_SECRET_KEY`. Set `SUPABASE_STORAGE_BUCKET=file-uploader`. A legacy server `service_role` key also works. Keep the secret key in server environment configuration.
4. Run the read-only connection check.

```powershell
npm.cmd run storage:check
```

5. After the check succeeds, set `STORAGE_PROVIDER=supabase` in `.env` and restart the app. Upload a test TXT file at the root and inside a folder. Check the private bucket, file details, downloads, and a second account's direct access attempts.

Passport remains responsible for authentication. The server authorizes a file before requesting a download URL with a 60-second lifetime. Anyone holding that URL can retrieve the object until expiry. The database stores the provider, bucket, object key and stable authenticated object URL. Signed URLs are generated per download.

The official `@supabase/supabase-js` SDK handles Storage requests. Bucket privacy is checked before uploads and signing downloads. Temporary upload files are removed after cloud operations. Failed metadata saves trigger cloud cleanup after checking whether the insert committed. If cleanup or reconciliation also fails, the server logs the bucket and key for recovery. An abrupt process termination can leave a temporary file or a cloud object that requires reconciliation.

Uploads remain limited to one file and 10,000,000 bytes. Type validation checks the extension and client-reported MIME type. It does not inspect file contents.

## Existing local files

The cloud migration labels existing rows `LOCAL`. These files keep their original keys and continue downloading from `uploads/`, including when new uploads use Supabase. Retain the local database and `uploads/` until transition verification is complete.

Use the transition command to inventory local files, apply the copies, and verify migrated objects against the retained originals.

```powershell
npm.cmd run storage:migrate
npm.cmd run storage:migrate -- --apply
npm.cmd run storage:migrate -- --verify
```

The inventory checks every source file's path and recorded size before changing any location. Applying copies each file to a stable private object key, downloads and compares its bytes, then conditionally updates its database location. It preserves IDs, owners, folders, names, MIME types, sizes and upload times. The original local files are retained. Complete this transition before deploying to an ephemeral filesystem.

If a run stops after copying an object, a rerun verifies and reuses that destination. Concurrent runs share the same destination and a conditional database update. A mismatched cloud copy stops the transition for that file and requires investigation. Previously completed files stay migrated. The `--verify` command derives the retained original key from the reserved `ownerId/migrated/originalKey` object path and compares all migrated copies again. Keep the local originals available when using this verification command.

The initial four local files were migrated and their downloaded bytes compared with the retained originals. Their metadata was preserved, and a second apply run found zero local records to migrate.

## Checks

```powershell
npm.cmd test
npm.cmd run db:check
git diff --check
```

The password test runs with the standard test command. Database suites require `TEST_DATABASE_URL` pointing to a migrated, disposable PostgreSQL database. With that variable set, run suites sequentially because they share the local uploads directory.

```powershell
node --experimental-strip-types --test --test-concurrency=1
```

Cloud tests use the installed Supabase SDK with mocked HTTP responses. Live bucket privacy, credentials, signed URL expiry and file persistence require verification against the configured project.

To verify real Storage through the application routes, use the configured private bucket and a local PostgreSQL database.

```powershell
npm.cmd run storage:verify
```

This command creates two temporary accounts, uploads small TXT files at the root and inside a folder, migrates a temporary local file and downloads it through its original ID, checks exact downloaded bytes and attachment filenames, tests anonymous and cross-user access, forces a metadata-save failure to check cleanup, deletes a populated folder, and waits for a signed URL to expire. It removes the temporary accounts, sessions and objects afterward. It runs cloud mode within the verification process. Failures are reported with safe identifiers, and a cleanup failure includes the temporary owner IDs for recovery.

The configured private Supabase bucket passed live verification, including rejection of an expired signed URL and a successful fresh download. Public application deployment and persistence across redeployment require further verification.

## Production preparation

The approved public target is now Workers Free, D1 and private R2 Standard. The Node configuration below remains a reference for the working local application and rollback. Cloudflare compatibility verification is isolated from the existing database and files.

The runtime is pinned to the tested Node 22.13.0 release through `.node-version`, with Node 22 bounds in `package.json`. The build generates the Prisma client at its existing output path. Production startup validates HTTPS and cloud-storage settings, runs pending migrations with `prisma migrate deploy`, and starts the Express server on `0.0.0.0` using the host's `PORT`.

Use these commands in the Node host's build and start settings.

| Setting | Value |
| --- | --- |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm run start:production` |
| Health check path | `/healthz` |

The build includes development dependencies because the installed Prisma CLI is needed for generation and deployment migrations. The start command stops on migration failure. It preserves the TypeScript import and type-stripping runtime configuration. The readiness endpoint checks PostgreSQL and returns a generic 503 when it is unavailable. Shutdown stops accepting requests, drains connections, stops the session-cleanup timer and disconnects Prisma.

Preparation passed 35 automated tests against a disposable database, including readiness failure responses and trusted-proxy cookie behavior. A separate source snapshot passed a clean dependency install, Prisma generation without an existing generated client, fresh migrations, registration, Secure-cookie login, and session restoration after restarting the application. This rehearsal used Windows, a disposable local PostgreSQL database and simulated HTTPS forwarding. Linux shutdown signals and real hosting ingress remain to be verified.

Configure these variables through the hosting provider's secret settings.

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Production PostgreSQL connection with TLS |
| `SESSION_SECRET` | A random server secret, retained across redeployments |
| `APP_ORIGIN` | The exact public HTTPS origin |
| `TRUST_PROXY_HOPS` | The verified proxy-hop count for the selected host |
| `STORAGE_PROVIDER` | `supabase` |
| `SUPABASE_URL` | The configured Supabase project origin |
| `SUPABASE_SECRET_KEY` | The server secret key |
| `SUPABASE_STORAGE_BUCKET` | The configured private bucket name |

The proxy setting defaults to zero. Verify the actual ingress topology before setting it on a host. Production cookies remain Secure, HttpOnly and SameSite=Lax, with the existing 24-hour lifetime. The session store stays in PostgreSQL across application restarts.

For Supabase PostgreSQL in this server-based app, its Prisma guide supports the session-pooler connection on port 5432 for runtime queries and migrations. Use the Connect dialog to obtain the connection and URL-encode the password. Configure TLS using the provider's connection instructions. Keep application tables inaccessible through the public Data API, using its exposure controls or an unexposed schema. [Supabase Prisma guide](https://supabase.com/docs/guides/database/prisma) · [Supabase Data API controls](https://supabase.com/docs/guides/api/securing-your-api)

Before the first public release, prepare a protected backup and transfer the existing users, folders and cloud file metadata to the production database. Verify IDs, password hashes, ownership, timestamps and storage locations. Rehearse the transfer and compare row counts before live use. New logins establish cookies on the public origin. Production migration commands must use the production connection, and must preserve existing rows.

For local production commands, place production values in the ignored `.env.production` file and load it explicitly. These PowerShell-compatible commands run generation and schema migrations against that configured connection.

```powershell
node --env-file=.env.production node_modules/prisma/build/index.js generate
node --env-file=.env.production node_modules/prisma/build/index.js migrate deploy
node --experimental-strip-types --env-file=.env.production scripts/startProduction.js
```

## Deployment status

Public deployment is pending. The approved target is Cloudflare Workers Free, D1 and private R2 Standard. An isolated compatibility harness is under `workers/compatibility`. It reuses the current Passport configuration, authentication routes, controllers, validators and EJS source views through test-only module aliases. The current Node/PostgreSQL application is still the working application. Its database, accounts and stored objects have not been migrated or reset. A verified application URL will be placed directly below this README's title after full deployment verification.

## Cloudflare compatibility checkpoint

The D1 adapter is pinned to the installed Prisma version, 7.10.1. Wrangler is pinned to 4.168.0. The separate SQLite schema generates a Cloudflare client without replacing the PostgreSQL client. EJS 7 templates are compiled at build time using `Template.source`, explicit locals and escaped output, so rendering needs no runtime code generation. Existing CSS and browser scripts are copied as Worker assets.

Run these commands from the repository root in PowerShell.

```powershell
node scripts/prepareWorkerCompatibility.js
npm.cmd run build:worker:compat
node --test tests/passwordService.test.js tests/workerPasswordService.test.js tests/workerViews.test.js
npx.cmd wrangler d1 migrations apply cloud-storage-compat --local --config workers/compatibility/wrangler.jsonc
npm.cmd run worker:compat:dev
```

The preparation command generates two secrets in an ignored `.dev.vars` file and retains them on reruns. The harness returns 404 unless a request supplies its probe token. Test accounts must use the reserved `@worker-probe.invalid` domain. The verification command checks rendering, assets, registration, Passport/D1 sessions, expiry, logout, an R2 upload/download byte comparison and direct cross-user access, then removes its synthetic records and objects.

For local verification in another terminal, use the configured HTTPS origin to exercise the production cookie behavior through simulated forwarding.

```powershell
$env:WORKER_PROBE_APP_ORIGIN = 'https://cloud-storage-compat.jahphet.workers.dev'
npm.cmd run worker:compat:verify -- http://localhost:8787
```

The isolated D1 database and private R2 Standard bucket have been created, and the D1 binding is configured. Cloudflare confirmed Workers Free when rejecting a configurable CPU limit with API code 100328; Free uses its fixed limit. The isolated probe is not the full application. Local and live functional checks passed. Actual deployed CPU measurements exceeded the published Free allowance, as recorded below. The probe token has been removed after cleanup, so test endpoints return 404 until the test secrets are restored deliberately.

The current password candidate is native scrypt with N=16384, r=8, p=5, a random 16-byte salt and a 32-byte derived key, using one of [OWASP's recommended parameter sets](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt). The earlier PBKDF2-HMAC-SHA256 candidate passed locally but was rejected by the deployed runtime because its 600,000 iterations exceed Cloudflare's 100,000-iteration implementation cap. The scrypt candidate passed live authentication, but its CPU measurements do not fit the Free allowance. No existing Argon2 hash has been changed. A proposed credential-preserving transition is a local tool that verifies each existing password against its Argon2 hash and creates the new hash using that same password in memory. This needs no password disclosure in chat. Hashes cannot be converted directly without the password. A reset would need explicit approval.

The installed D1 adapter warns that Prisma transactions execute as individual queries, so the PostgreSQL `FOR UPDATE` folder-deletion transaction cannot be carried over. Full application adaptation must use appropriate D1 atomic batches or database constraints and test concurrent upload/deletion. The probe uses only single-record writes and has no folder mutation routes. Session-store timers are disabled with `checkPeriod: 0`; expiry is checked on reads, with scheduled pruning to be added during full adaptation. [Prisma 7 D1 guide](https://www.prisma.io/docs/guides/v7/deployment/cloudflare-d1) · [D1 atomic batches](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)

R2 Standard includes free allowances, with billable usage beyond them. Before public release, implement upload/storage quotas, request-rate controls and usage alerts with conservative headroom. These application controls do not constitute a provider-enforced billing cap. Leave R2 public access disabled. Do not upgrade Workers or enable paid services as part of this checkpoint.

## Deployment reference and readiness

The two reference applications returned HTTP 200 on November 27, 2026. Their source deployments were reviewed before preparing this workflow.

| Reference | Verified deployment pattern | Database |
| --- | --- | --- |
| [Inventory application](https://inventory-application.jahphet.workers.dev/) · [source](https://github.com/jahphetB/Inventory-application) | Express on Workers, EJS 7 compiled at build time, static assets, a public workers.dev address | PostgreSQL through Hyperdrive |
| [Original message board](https://message-board.jahphet.workers.dev/) · [source](https://github.com/jahphetB/message-board) | Express through `httpServerHandler`, EJS 3 compiled at build time, static assets, a public workers.dev address | PostgreSQL through a request-scoped `pg` pool |

The original message board is a separate repository and Worker from `message-board-auth`. Its deployment has no Passport authentication or file-storage integration. The inventory repository's local Worker and Wrangler configuration matched its public main branch at inspection. Cloud Storage follows their Express/rendering/assets approach while retaining the approved D1/R2 migration direction. Existing reference applications and their resources are unchanged.

These PowerShell commands validate the prepared bundle and inspect deployment prerequisites. The readiness command is read-only and writes a safe report to ignored `output/cloudflare-readiness.json`.

```powershell
npm.cmd run build:worker:compat
npm.cmd run worker:compat:check -- --offline
npm.cmd run worker:compat:bundle
npm.cmd run worker:compat:check
```

The offline check validates configuration and required build files. The online check additionally checks R2 access, the target bucket and D1 binding. A nonzero result means prerequisites are missing. It does not create resources, alter a subscription, upload secrets or deploy code. Local secrets are checked for file presence only. Remote secrets and deployed authentication CPU remain separate verification steps.

Before remote preparation, confirm Workers Free in the account dashboard and activate R2. Once the plan is confirmed, record that confirmation only in the current PowerShell process.

```powershell
$env:WORKERS_FREE_CONFIRMED = 'true'
```

After account setup, create the isolated compatibility resources using the installed Wrangler commands below. These commands must target only the compatibility resources. Reruns should reuse existing resources, so inspect the readiness report first.

```powershell
npx.cmd wrangler d1 create cloud-storage-compat --config workers/compatibility/wrangler.jsonc --update-config=false
npx.cmd wrangler r2 bucket create cloud-storage-compat --storage-class Standard --config workers/compatibility/wrangler.jsonc --update-config=false
```

Copy the newly returned D1 UUID into the existing `DB` binding's `database_id` in `workers/compatibility/wrangler.jsonc`. Keep the bucket private, with its public development URL disabled and no public custom domain. Recheck readiness, then apply the isolated migration, upload the two generated test secrets and deploy.

```powershell
npm.cmd run worker:compat:check
npx.cmd wrangler d1 migrations apply cloud-storage-compat --remote --config workers/compatibility/wrangler.jsonc
npx.cmd wrangler secret bulk workers/compatibility/.dev.vars --config workers/compatibility/wrangler.jsonc
npx.cmd wrangler deploy --config workers/compatibility/wrangler.jsonc
npm.cmd run worker:compat:verify -- https://cloud-storage-compat.jahphet.workers.dev
```

This address belongs to the isolated compatibility harness. Record real registration/login invocation CPU metrics from Cloudflare Workers Logs, including failed invocations. Request duration and bundle size are insufficient evidence. Review the live compatibility result before adapting the remaining application or migrating existing data. The final full application will receive its own verified public address.

## Live compatibility result

The isolated Worker was deployed on November 27, 2026. Version `be0a670d-8179-4128-8799-9c5affb4df6f` passed the live verification command, including original EJS rendering/assets, registration, Passport login, D1 session restoration, expiry, logout, private R2 upload, byte-identical attachment download, and direct cross-user rejection. Synthetic cleanup succeeded. A separate remote query confirmed zero users, sessions, files and folders afterward. R2's managed public domain was disabled and there were no custom domains.

Cloudflare's live traces reported the following CPU times for the scrypt candidate, independently of network/request duration:

| Request | CPU samples | HTTP result |
| --- | --- | --- |
| Registration | 263 ms, 162 ms | Both 303 |
| Login | 244 ms, 200 ms | Both 302 |
| Small file upload | 29 ms | 201 |
| Owned download | 23 ms | 200 |

All sampled authentication requests exceeded Workers Free's documented 10 ms CPU allowance. Cloudflare returned successful responses and no CPU termination occurred in this test. Its documented occasional CPU flexibility does not establish reliable suitability for this workload. The checkpoint therefore establishes functional compatibility, with Free-plan CPU suitability unresolved. [Cloudflare CPU limits](https://developers.cloudflare.com/workers/platform/limits/#cpu-time)

The redacted observations and cleanup evidence are committed in `workers/compatibility/verification.json`. Headers, cookies, request bodies and application log messages are excluded. To summarize a future trace capture safely, use:

```powershell
node scripts/summarizeWorkerCompatibility.js output/compatibility-tail.jsonl DEPLOYED_VERSION_ID
```

The temporary probe access secret was removed after verification and the former credential now receives 404. Existing PostgreSQL users, Argon2 hashes and source uploads remain unchanged. The original database and storage services remain available for rollback. Full application migration, data transfer, redeployment persistence, idle checks and final public verification remain unfinished. Moving this measured workload to Workers Paid would require explicit approval; its minimum subscription is $5/month with possible additional usage charges. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
