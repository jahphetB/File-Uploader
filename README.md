# Cloud Storage

Cloud Storage is a personal file storage application built with Express, EJS, Passport, PostgreSQL and Prisma. Accounts use database sessions. Users can organize files in folders, preview selected and stored files, view file details and download their own files.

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

## Deployment status

Public deployment is pending. The production provider, database connection and origin need configuration and live verification. The verified public URL will be placed directly below this README's title after deployment.
