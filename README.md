# Cloud Storage

Live: [https://cloud-storage.jahphet.workers.dev](https://cloud-storage.jahphet.workers.dev)

Your files, accessible anywhere. A personal file-storage application for The Odin Project, with registration, Passport authentication, database sessions, folders, private uploads, file details, preview dialogs and authorized downloads.

## Production architecture

The public application runs on Cloudflare Workers Free, D1 and a private R2 Standard bucket. Express 5, EJS, Passport, express-session, Prisma 7 and the Prisma session store remain in use. The Worker reuses the existing routers, controllers, validators and views; deployment-specific implementations live in `workers/application` and `workers/compatibility`.

EJS templates are compiled during the build, avoiding runtime code generation. A separate SQLite Prisma schema generates the D1 client without replacing the local PostgreSQL client. Repositories resolve their Prisma client from the current request context. Downloads stream from private R2 after checking the file ID and owner.

New accounts use scrypt with N=16384, r=8, p=5. Existing Argon2id hashes are preserved and verified using bundled WebAssembly. Passwords remain 6–128 characters. Sessions last 24 hours and use the `file-uploader.sid` cookie with Secure, HttpOnly and SameSite=Lax. Keep `SESSION_SECRET` unchanged across deployments. State-changing requests must match `APP_ORIGIN` through Origin or Referer.

## Files, folders and previews

- My files lists all owned files; uploads from that page are Unfiled. Folder pages list and upload files within the owned folder.
- Folder names are trimmed, 1–80 characters, and may repeat. Folders have one level. Deleting a folder keeps its files as Unfiled.
- Uploads accept one PDF, JPEG, PNG or TXT file, up to **10,000,000 bytes**. Validation checks the extension and client-reported MIME type; it does not verify file contents.
- File details show the original filename, byte size and upload time. Every details, preview and download request checks ownership. R2 has no public domain or unprotected file route.
- Preview selected files before uploading, or stored files before downloading, in a near-full-screen dialog. Close with the button, Escape or backdrop. Text is rendered as plain text, limited to the first 100,000 bytes. PDF rendering depends on the browser's viewer, with a separate open-preview link.
- At widths up to 1024 px, the account menu contains the signed-in email and logout button. Night/Day mode persists in browser storage and initially follows the device preference.

Upload reservations enforce 100,000,000 bytes per user and 500,000,000 bytes across the application. Metadata failures trigger object cleanup after reconciliation. A six-hour scheduled task expires sessions and rate counters and reconciles stale upload reservations. Uncertain cleanup retains a reservation for recovery. Folder deletion uses an atomic D1 batch to move files to Unfiled before removing the folder.

## Free-plan limits

The application has daily shared request limits: 20 registrations, 3,000 login attempts, 100 uploads and 10,000 other dynamic requests. Per-IP ten-minute limits are 10, 60, 20 and 300 respectively. At most two buffered upload, authentication or preview requests run concurrently per isolate. Request limits return 429; storage limits return 413.

Workers Free documents 100,000 requests/day and **10 ms CPU per invocation**. Successful live authentication samples exceeded 10 ms. Cloudflare allowed those requests during verification, but can terminate sustained CPU-heavy work; Free-plan authentication reliability remains a limitation. Password parameters were not weakened to fit the limit. See [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

D1 Free includes 5 million rows read/day, 100,000 rows written/day and 5 GB total account storage. R2 Standard includes 10 GB-month storage, 1 million Class A operations and 10 million Class B operations monthly, with free egress. These allowances are shared across the account. R2 bills overages; application quotas reduce usage but are not a billing cap or a guarantee of a zero invoice. No Workers Paid upgrade was selected. See [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) and [R2 pricing](https://developers.cloudflare.com/r2/pricing/).

## Build and deploy

Use Node 22.13.0 or a compatible Node 22 release. Commands below work in PowerShell. Wrangler is pinned in the lockfile.

```powershell
npm.cmd ci
npm.cmd run build:worker
npx.cmd wrangler login
npx.cmd wrangler d1 migrations apply cloud-storage --remote --config workers/application/wrangler.jsonc
npx.cmd wrangler secret put SESSION_SECRET --config workers/application/wrangler.jsonc
npm.cmd run worker:deploy
```

Enter secrets only at Wrangler's prompt or through the Cloudflare dashboard. On subsequent deployments, retain the existing session secret and skip the secret command. Apply pending migrations without resetting D1. The checked-in configuration identifies this deployment's D1 database and R2 bucket; another account must create its own resources and update those identifiers.

`workers/application/wrangler.jsonc` configures the HTTPS origin, D1 `DB` binding, R2 `FILES` binding, static assets and six-hour cleanup schedule. `/healthz` checks D1 and returns a generic status. Production needs no PostgreSQL or Supabase credentials. `MAINTENANCE=true` closes the app during controlled maintenance. The temporary `DEPLOYMENT_TOKEN` used for release verification is removed remotely afterward; internal verification routes then return 404.

The Worker development command retains production HTTPS origin and secure-cookie settings. Use the Node application below for normal local HTTP browser development.

## Existing data and rollback

The release copied **2 users, 1 folder and 5 files** from the existing PostgreSQL/Supabase application. IDs, original password hashes, ownership, folder associations, names, sizes and timestamps were preserved. Each private R2 copy was downloaded and compared with its backup using SHA-256. D1 stores the provider, bucket, object key and stable `r2://` reference; expiring URLs are not stored as permanent locations.

Source PostgreSQL records and Supabase objects were left unchanged. Protected backups are in ignored `output/cloudflare-backup-*` directories. They contain account hashes and source session data: keep them private and out of commits or public hosting. Source sessions are backed up but not imported; sign in again on the new hostname. Subsequent public writes belong to D1/R2 and are not synchronized back to the old app.

The migration helper takes a read-only snapshot, copies and verifies objects, and imports metadata without resetting tables. It refuses changed source data, conflicting destination records or different object bytes, and can resume an interrupted apply. Final exact-count verification deliberately rejects unrelated new destination records; run it before accepting destination writes.

```powershell
node --experimental-strip-types --env-file=.env scripts/migrateToCloudflare.js --backup
node --experimental-strip-types --env-file=.env scripts/migrateToCloudflare.js --apply output/PRIVATE_BACKUP_DIRECTORY
node --experimental-strip-types --env-file=.env scripts/migrateToCloudflare.js --verify output/PRIVATE_BACKUP_DIRECTORY
```

## Local Node/PostgreSQL application

The original app remains available for local development and rollback. Create `.env` from `.env.example`, configure local PostgreSQL, a session secret and `APP_ORIGIN=http://localhost:3000`, then run:

```powershell
npm.cmd ci
npx.cmd prisma generate
npx.cmd prisma migrate deploy
npm.cmd run dev
```

Prisma generates the PostgreSQL client into `src/generated/prisma` with TypeScript imports. Existing Node scripts retain `--experimental-strip-types`. Local uploads stay outside `public`, in ignored `uploads/`. Set `STORAGE_PROVIDER=supabase` to use the retained private Supabase integration; its credentials stay in `.env`. The `storage:check`, `storage:migrate` and `storage:verify` npm scripts remain available for that implementation. Cloudflare production does not depend on it.

## Verification

```powershell
node --test tests/passwordService.test.js tests/workerPasswordService.test.js tests/workerViews.test.js tests/workerTraceSummary.test.js tests/workerLegacyPassword.test.js
git diff --check
```

PostgreSQL integration suites require `TEST_DATABASE_URL` pointing to a migrated disposable database. Run them sequentially because they share the local upload directory:

```powershell
node --experimental-strip-types --test --test-concurrency=1
```

Release verification includes the application route suite, exact 10 MB boundary, invalid uploads, forced metadata failure and cleanup, direct cross-user requests, folder deletion racing an upload, quotas, legacy password login, secure cookies, logout, and session/file persistence across a real redeployment. Public browser checks cover registration, login/logout, responsive account controls, saved themes, all four selected-file previews and a stored-file preview/download. Redacted observations are recorded in `workers/application/verification.json`.

`scripts/verifyWorkerApplication.js` and `scripts/verifyWorkerPersistence.js` require temporary deployment access and create only synthetic `@cloud-storage-test.invalid` accounts. Raw traces and browser artifacts stay in ignored `output/`. `scripts/summarizeWorkerCompatibility.js` produces a metrics-only trace summary without headers, cookies or bodies.
