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

Public deployment is pending. The Node host and production PostgreSQL connection still need selection and configuration. Linux build behavior, actual host proxy settings, production data transfer, live HTTPS sessions and persistence across redeployments require verification on the selected provider. The verified public URL will be placed directly below this README's title after deployment.

Hosting offers were checked on November 26, 2026. Prices below are USD, with account eligibility and any taxes checked before signup.

| Node host | Entry option | Relevant tradeoff |
| --- | --- | --- |
| [Northflank](https://northflank.com/pricing) | Sandbox is free, with up to $20/month of resources | Advertises always-on services. Requires a valid payment method. Confirm the Sandbox allocation and billing controls in the account before creating resources. |
| [Render](https://render.com/docs/free) | Free web service | Sleeps after 15 minutes idle, with about a minute to wake. Unusually high service-initiated traffic to an external database or object storage can cause suspension. |
| [Railway](https://docs.railway.com/pricing/plans) | Free includes $1/month usage. Hobby has a $5/month minimum including $5 usage | Free stops when the allowance is exhausted. Hobby bills usage above its allowance. Our two-minute session-cleanup queries may prevent Free services from sleeping under its outbound-activity rule. [Free plan details](https://docs.railway.com/pricing/free-plan) |
| [Koyeb](https://www.koyeb.com/docs/reference/instances) | One free 512 MB, 0.1 vCPU service | Sleeps after one hour idle. Its billing FAQ requires a card and describes Pro as the default signup selection, with a prorated charge. Confirm the selected plan before submitting billing information. [Billing FAQ](https://www.koyeb.com/docs/faqs/pricing) |
| [Fly.io](https://docs.fly.io/about/free-plan) | $5/month usage credit with a card | More deployment configuration. Exhausting the credit automatically switches to paid usage and bills the entire month from the first cent. |

Northflank Sandbox is the first option to evaluate for an always-on portfolio deployment, subject to its account and billing terms. Render Free remains a straightforward option if its idle wake-up delay is acceptable. No hosting account, paid service or remote deployment has been created by this preparation.

Using the existing Supabase project for both PostgreSQL and private Storage avoids another provider account. Its [Free plan](https://supabase.com/pricing) includes a 500 MB database and 1 GB of file storage, but pauses after a week of inactivity. These free offerings suit a small portfolio demonstration and have availability and usage limits that must be accepted before launch.
