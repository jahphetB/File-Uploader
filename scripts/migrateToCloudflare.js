import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { prisma } from "../src/db/prisma.js";
import { downloadCloudFile } from "../src/services/cloudStorageService.js";
import { uploadDirectory } from "../src/config/storage.js";

const mode = process.argv[2] ?? "--backup";
assert.ok(["--backup", "--apply", "--verify"].includes(mode));
const outputRoot = path.resolve("output");
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fingerprint = (data) => digest(JSON.stringify({ users: data.users, folders: data.folders, files: data.files }));
let stage = "source snapshot";
let directory;
async function snapshot() {
	assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.DATABASE_URL).hostname), "Expected the existing local PostgreSQL source.");
	const [users, folders, files, sessions] = await prisma.$transaction([
		prisma.user.findMany({ orderBy: { id: "asc" } }), prisma.folder.findMany({ orderBy: { id: "asc" } }),
		prisma.file.findMany({ orderBy: { id: "asc" } }), prisma.session.findMany(),
	], { isolationLevel: "RepeatableRead" });
	return JSON.parse(JSON.stringify({ users, folders, files, sessions }));
}
function run(args, allowMissing = false) {
	const result = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", ...args, "--config", "workers/application/wrangler.jsonc"], { encoding: "utf8", timeout: 120_000 });
	if (result.status !== 0) {
		if (allowMissing && /404|NoSuchKey|not exist|No such object|No such key/i.test(`${result.stderr}\n${result.stdout}`)) return null;
		throw Object.assign(new Error("Cloudflare migration command failed."), { code: "CLOUDFLARE_COMMAND_FAILED" });
	}
	return result.stdout;
}
function destination() {
	const result = {};
	for (const table of ["User", "Folder", "File"]) {
		const raw = run(["d1", "execute", "cloud-storage", "--remote", "--json", "--command", `SELECT * FROM ${table} ORDER BY id`]);
		const parsed = JSON.parse(raw.slice(raw.indexOf("[")));
		result[table] = parsed.flatMap((entry) => entry.results ?? []);
	}
	return result;
}
function fileDestination(file) {
	const storageKey = `${file.ownerId}/${file.id}`;
	return { ...file, storageProvider: "R2", storageBucket: "cloud-storage", storageKey, storageUrl: `r2://cloud-storage/${storageKey}` };
}
const columns = {
	User: ["id", "email", "passwordHash", "createdAt", "updatedAt"],
	Folder: ["id", "name", "ownerId", "createdAt", "updatedAt"],
	File: ["id", "originalName", "storageKey", "storageProvider", "storageBucket", "storageUrl", "mimeType", "size", "createdAt", "ownerId", "folderId"],
};
function comparable(value, key) { return key.endsWith("At") ? (typeof value === "number" ? value : Date.parse(value)) : value; }
function checkDestination(data, existing, complete) {
	const maps = { User: data.users, Folder: data.folders, File: data.files.map(fileDestination) };
	for (const table of Object.keys(maps)) {
		const expected = new Map(maps[table].map((row) => [row.id, row]));
		if (complete) assert.equal(existing[table].length, expected.size, `${table} count differs.`);
		for (const row of existing[table]) {
			const source = expected.get(row.id);
			assert.ok(source, "Destination contains records outside this backup; review before continuing.");
			for (const key of columns[table]) assert.ok(comparable(row[key], key) === comparable(source[key], key), `${table} metadata differs; no destination records were overwritten.`);
		}
	}
}
function literal(value, key) {
	if (value === null || value === undefined) return "NULL";
	if (key.endsWith("At")) return String(comparable(value, key));
	if (typeof value === "number") { assert.ok(Number.isFinite(value)); return String(value); }
	assert.ok(!value.includes("\0"));
	return "'" + value.replaceAll("'", "''") + "'";
}
try {
	let data, manifest;
	if (mode === "--backup") {
		data = await snapshot();
		directory = path.join(outputRoot, `cloudflare-backup-${new Date().toISOString().replaceAll(":", "-")}-${randomUUID().slice(0, 8)}`);
		await mkdir(path.join(directory, "files"), { recursive: true, mode: 0o700 });
		await writeFile(path.join(directory, "source.json"), JSON.stringify(data), { mode: 0o600 });
		manifest = { createdAt: new Date().toISOString(), sourceFingerprint: fingerprint(data), counts: { users: data.users.length, folders: data.folders.length, files: data.files.length, sessions: data.sessions.length }, files: [] };
		stage = "source file backup";
		for (const file of data.files) {
			assert.ok(uuid.test(file.id) && uuid.test(file.ownerId));
			assert.ok(file.size >= 0 && file.size <= 10_000_000);
			let contents;
			if (file.storageProvider === "SUPABASE") contents = await downloadCloudFile({ bucket: file.storageBucket, key: file.storageKey });
			else {
				assert.equal(file.storageProvider, "LOCAL"); assert.ok(uuid.test(file.storageKey));
				contents = await readFile(path.join(uploadDirectory, file.storageKey));
			}
			assert.equal(contents.length, file.size);
			await writeFile(path.join(directory, "files", `${file.id}.bin`), contents, { mode: 0o600 });
			manifest.files.push({ id: file.id, bytes: contents.length, sha256: digest(contents) });
		}
		await writeFile(path.join(directory, "manifest.json"), JSON.stringify(manifest, null, "\t"), { mode: 0o600 });
		console.log("Protected source backup completed.", { directory, counts: manifest.counts });
	} else {
		directory = path.resolve(process.argv[3] ?? "");
		assert.ok(directory.startsWith(outputRoot + path.sep), "Use a backup inside the ignored output directory.");
		data = JSON.parse(await readFile(path.join(directory, "source.json"), "utf8"));
		manifest = JSON.parse(await readFile(path.join(directory, "manifest.json"), "utf8"));
		assert.equal(fingerprint(data), manifest.sourceFingerprint);
		assert.equal(fingerprint(await snapshot()), manifest.sourceFingerprint, "Source records changed; take a fresh backup before release.");
		for (const user of data.users) assert.match(user.passwordHash, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
		stage = "destination metadata preflight";
		checkDestination(data, destination(), mode === "--verify");
		stage = "R2 copy and byte verification";
		for (const file of data.files) {
			assert.ok(uuid.test(file.id) && uuid.test(file.ownerId));
			const info = manifest.files.find((entry) => entry.id === file.id);
			const sourcePath = path.join(directory, "files", `${file.id}.bin`);
			assert.equal(digest(await readFile(sourcePath)), info.sha256);
			const object = `cloud-storage/${file.ownerId}/${file.id}`;
			const downloaded = path.join(directory, "files", `${file.id}.verified.bin`);
			const found = run(["r2", "object", "get", object, "--remote", "--file", downloaded], true);
			if (found === null) {
				assert.equal(mode, "--apply", "Migrated R2 object is missing.");
				run(["r2", "object", "put", object, "--remote", "--file", sourcePath, "--content-type", file.mimeType]);
				run(["r2", "object", "get", object, "--remote", "--file", downloaded]);
			}
			assert.equal(digest(await readFile(downloaded)), info.sha256, "R2 bytes differ; destination was not overwritten.");
		}
		if (mode === "--apply") {
			stage = "D1 metadata import";
			const statements = [];
			for (const [table, rows] of Object.entries({ User: data.users, Folder: data.folders, File: data.files.map(fileDestination) })) {
				for (const row of rows) statements.push(`INSERT INTO "${table}" (${columns[table].map((key) => `"${key}"`).join(",")}) VALUES (${columns[table].map((key) => literal(row[key], key)).join(",")}) ON CONFLICT(id) DO NOTHING;`);
			}
			const importFile = path.join(directory, "import.sql");
			await writeFile(importFile, statements.join("\n"), { mode: 0o600 });
			if (statements.length) run(["d1", "execute", "cloud-storage", "--remote", "--file", importFile]);
			checkDestination(data, destination(), true);
		}
		console.log("Cloudflare migration verified.", { mode, counts: manifest.counts, verifiedObjects: manifest.files.length, sourcePreserved: true });
	}
} catch (error) {
	console.error("Cloudflare migration stopped safely.", { stage, code: error.code ?? error.name, backupDirectory: directory });
	process.exitCode = 1;
} finally { await prisma.$disconnect(); }
