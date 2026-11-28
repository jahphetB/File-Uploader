# Cloud Storage

[Use Cloud Storage online](https://cloud-storage.jahphet.workers.dev)

**Your files, accessible anywhere.**

Cloud Storage is a personal file-storage app. Upload documents and images, organize them in folders, preview their contents and download them from your phone or computer.

## Features

- Create an account, log in and log out.
- Keep files private unless you share a link.
- Upload PDF, JPEG, PNG and TXT files, up to **10 MB per file**.
- Create, rename and delete folders. Deleting a folder keeps its files in **Unfiled**.
- Browse all your files or open a folder to see its contents.
- Preview a selected file before uploading, or a saved file before downloading.
- View each file's original name, size and upload time.
- Share an individual file or folder with a unique, read-only link that expires after 1, 7 or 30 days.
- Switch between day and night mode, with your preference saved in the browser.
- Use a responsive layout with an account menu on smaller screens.

The online app allows up to **100 MB per account**. Folders have one level. PDF previews use your browser's PDF viewer; text previews show the first 100,000 bytes.

## Use it online

1. Open [Cloud Storage](https://cloud-storage.jahphet.workers.dev) and create an account.
2. Log in and open **My files** to upload a file, or **My folders** to create a folder first.
3. Choose a file and use **Preview selected file** if you want to review it before uploading.
4. Open a saved file to see its details, preview it or download it.

**My files** lists everything you own. Uploads made there are Unfiled; uploads made inside a folder belong to that folder. On phones and tablets, open the three-bar account menu to see your email or log out.

To share something, open its file details or folder page and select **Share file** or **Share folder**. A popup lets you choose an expiration, create the link and copy it without leaving the page. Anyone with the link can view, preview and download without an account. Folder links include files added to that folder later. Use **Stop sharing** to revoke access, or **Replace link** to invalidate the old URL and create a new one.

## How the app works

```mermaid
flowchart TB
	you["You<br/>Phone, tablet or computer"]
	app["Cloud Storage<br/>Checks who can access each file"]
	records["App records<br/>Accounts, folders and file details"]
	files["Private file storage<br/>Your documents and images"]
	you <-->|"Upload, preview and download"| app
	app <-->|"Find your account and files"| records
	app <-->|"Save or retrieve a file"| files
```

The app keeps information about your files separate from the files themselves. When you open a preview or download, it checks that the file belongs to your account before sending its contents to your browser.

## Run locally

You will need **Node.js 22.13 or a later Node 22 release**, npm and PostgreSQL. The commands below work in Windows PowerShell.

### 1. Get the app

```powershell
git clone https://github.com/jahphetB/File-Uploader.git
Set-Location File-Uploader
npm.cmd ci
Copy-Item .env.example .env
```

### 2. Configure it

Create an empty PostgreSQL database. In `.env`, set:

- `DATABASE_URL` to your database connection string, including your database username and password.
- `SESSION_SECRET` to a long random value. Generate one locally with the command below and copy the result into `.env`.
- `APP_ORIGIN=http://localhost:3000` and `PORT=3000`.
- `STORAGE_PROVIDER=local` to keep uploaded files on your computer.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep `.env` private. Supabase settings are optional and are not needed for local disk storage.

### 3. Prepare the database and start

```powershell
npm.cmd run build
npm.cmd run db:deploy
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000). Local uploads are stored in `uploads/`, outside the public website directory. Keep that directory and your database to retain your local files and accounts.

## Built with

JavaScript, Express 5, EJS, Passport, express-session, Prisma 7, Multer and custom CSS. The online app runs on Cloudflare Workers with D1 for app records and private R2 storage for files. Local development uses Node.js, PostgreSQL and disk storage.

## Development commands

| Command | Purpose |
| --- | --- |
| `npm.cmd run dev` | Run the local app with automatic restarts |
| `npm.cmd start` | Run the local app |
| `npm.cmd run build` | Generate the PostgreSQL database client |
| `npm.cmd run build:worker` | Generate the Cloudflare client and bundle views and assets |
| `npm.cmd test` | Run automated checks |

Run `npm.cmd run build:worker` before testing to include the compiled Worker views and password checks. Database integration tests require `TEST_DATABASE_URL` pointing to a separate, migrated test database. The test command runs suites sequentially.
