import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, readdir, rm, writeFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

// Use local PostgreSQL for temporary accounts and the configured real private bucket.
const database = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(database.hostname)) {
	throw new Error("Live Storage verification requires a local DATABASE_URL.");
}
process.env.STORAGE_PROVIDER = "supabase";
process.env.NODE_ENV = "test";

const { getSupabaseSettings, uploadDirectory } = await import("../src/config/storage.js");
const { url, key, bucket } = getSupabaseSettings();
const supabase = createClient(url, key, {
	auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
	global: { fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(30_000) }) },
});
const { default: app } = await import("../src/app.js");
const { prisma } = await import("../src/db/prisma.js");
const { sessionStore } = await import("../src/middleware/sessionMiddleware.js");
const { saveUploadedFile } = await import("../src/services/fileService.js");
const { checkCloudStorage } = await import("../src/services/cloudStorageService.js");
const { migrateLocalFile, verifyMigratedFile } = await import("../src/services/storageMigrationService.js");
const emails = [0, 1].map(() => `storage-verification-${randomUUID()}@example.invalid`);
const users = [];
const cookies = [];
const contents = Buffer.from("Private Storage verification\r\n" + randomUUID());
const temporaryPaths = [];
const initialDisk = (await readdir(uploadDirectory)).sort();
let stage = "startup";
let server;
let base;

const request = (path, { cookie, body } = {}) => fetch(base + path, {
	method: body ? "POST" : "GET",
	headers: { origin: process.env.APP_ORIGIN, ...(cookie ? { cookie } : {}) },
	body, redirect: "manual", signal: AbortSignal.timeout(45_000),
});
const uploadForm = (name) => {
	const form = new FormData();
	form.append("file", new Blob([contents], { type: "text/plain" }), name);
	return form;
};
async function objectsFor(ownerId) {
	const { data, error } = await supabase.storage.from(bucket).list(ownerId, { limit: 100 });
	assert.equal(error, null);
	const keys = [];
	for (const object of data) {
		const path = `${ownerId}/${object.name}`;
		if (object.id === null) keys.push(...await objectsFor(path));
		else keys.push(path);
	}
	return keys.sort();
}
async function downloadFromApp(file, cookie) {
	const response = await request(`/files/${file.id}/download`, { cookie });
	assert.equal(response.status, 303);
	assert.equal(response.headers.get("cache-control"), "no-store");
	const signedUrl = response.headers.get("location");
	assert.equal(new URL(signedUrl).origin, url);
	const download = await fetch(signedUrl, { signal: AbortSignal.timeout(30_000) });
	assert.equal(download.status, 200);
	assert.match(download.headers.get("content-disposition"), /^attachment;/);
	assert.ok(download.headers.get("content-disposition").includes(file.originalName));
	assert.deepEqual(Buffer.from(await download.arrayBuffer()), contents);
	return signedUrl;
}

// Application logs can include database query arguments. Emit only safe error identifiers.
const originalError = console.error;
console.error = (label, ...details) => originalError("Verification application error", {
	label: typeof label === "string" ? label.split(":")[0] : "unknown",
	code: details.find((detail) => detail?.code)?.code ?? "unknown",
});

try {
	stage = "private bucket check";
	await checkCloudStorage();
	server = app.listen(0, "127.0.0.1");
	await once(server, "listening");
	base = `http://127.0.0.1:${server.address().port}`;

	stage = "registration and login";
	for (const email of emails) {
		const password = randomUUID();
		const registration = await request("/register", {
			body: new URLSearchParams({ email, password, confirmPassword: password }),
		});
		assert.equal(registration.status, 303);
		const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
		assert.ok(user);
		users.push(user);
		const login = await request("/login", { body: new URLSearchParams({ email, password }) });
		assert.equal(login.status, 302);
		cookies.push(login.headers.getSetCookie()[0].split(";")[0]);
	}
	console.log("First-attempt registration and login passed for both temporary accounts.");

	stage = "root and folder uploads";
	const folderResponse = await request("/folders", {
		cookie: cookies[0], body: new URLSearchParams({ name: "Storage verification" }),
	});
	assert.equal(folderResponse.status, 303);
	const folderPath = folderResponse.headers.get("location");
	assert.equal((await request("/files", { cookie: cookies[0], body: uploadForm("root-verification.txt") })).status, 303);
	assert.equal((await request(`${folderPath}/files`, { cookie: cookies[0], body: uploadForm("folder-verification.txt") })).status, 303);
	const files = await prisma.file.findMany({ where: { ownerId: users[0].id } });
	assert.equal(files.length, 2);
	const expiresUrl = await downloadFromApp(files[0], cookies[0]);
	const token = new URL(expiresUrl).searchParams.get("token");
	const expiration = JSON.parse(Buffer.from(token.split(".")[1], "base64url")).exp;
	assert.ok(Number.isFinite(expiration));
	assert.ok(expiration * 1000 > Date.now());
	assert.ok(expiration * 1000 < Date.now() + 65_000);
	for (const file of files) {
		assert.equal(file.storageProvider, "SUPABASE");
		assert.equal(file.storageBucket, bucket);
		assert.ok(!file.storageUrl.includes("token="));
		const details = await request(`/files/${file.id}`, { cookie: cookies[0] });
		assert.equal(details.status, 200);
		assert.ok((await details.text()).includes(file.originalName));
		await downloadFromApp(file, cookies[0]);
	}
	console.log("Root and folder cloud uploads, details, attachment names and exact bytes passed.");

	stage = "direct unauthorized access";
	for (const file of files) {
		for (const suffix of ["", "/download"]) {
			assert.equal((await request(`/files/${file.id}${suffix}`, { cookie: cookies[1] })).status, 404);
			assert.equal((await request(`/files/${file.id}${suffix}`)).status, 303);
		}
		for (const mode of ["public", "authenticated"]) {
			const response = await fetch(`${url}/storage/v1/object/${mode}/${bucket}/${file.storageKey}`, {
				signal: AbortSignal.timeout(30_000),
			});
			assert.ok([400, 401, 403, 404].includes(response.status));
			await response.arrayBuffer();
		}
	}
	assert.equal((await request(`${folderPath}/files`, { cookie: cookies[1], body: uploadForm("foreign.txt") })).status, 404);
	assert.deepEqual(await objectsFor(users[1].id), []);
	console.log("Anonymous Storage requests and direct cross-user app requests were rejected.");

	stage = "local file migration";
	const localKey = randomUUID();
	const localPath = `${uploadDirectory}/${localKey}`;
	temporaryPaths.push(localPath);
	await writeFile(localPath, contents);
	const localFile = await prisma.file.create({ data: {
		ownerId: users[0].id,
		folderId: folderPath.split("/").at(-1),
		originalName: "migrated-verification.txt",
		storageKey: localKey,
		mimeType: "text/plain",
		size: contents.length,
	} });
	assert.equal(await migrateLocalFile(localFile), "migrated");
	const migrated = await prisma.file.findUnique({ where: { id: localFile.id } });
	await verifyMigratedFile(migrated);
	await downloadFromApp(migrated, cookies[0]);
	assert.equal((await request(`/files/${migrated.id}/download`, { cookie: cookies[1] })).status, 404);
	console.log("A migrated local file downloads through its original file ID with ownership enforced.");

	stage = "metadata failure cleanup";
	const before = await objectsFor(users[0].id);
	const filename = randomUUID();
	const path = `${uploadDirectory}/${filename}`;
	temporaryPaths.push(path);
	await writeFile(path, contents);
	await assert.rejects(saveUploadedFile(users[0].id, {
		originalname: "cleanup-verification.txt", filename, path, mimetype: "text/plain", size: contents.length,
	}, randomUUID()), { code: "P2025" });
	assert.deepEqual(await objectsFor(users[0].id), before);
	await assert.rejects(access(path), { code: "ENOENT" });
	console.log("A real cloud upload followed by a rejected metadata save cleaned its object and temporary file.");

	stage = "folder deletion";
	assert.equal((await request(`${folderPath}/delete`, { cookie: cookies[0], body: new URLSearchParams() })).status, 303);
	const detached = await prisma.file.findMany({ where: { ownerId: users[0].id } });
	assert.ok(detached.every((file) => file.folderId === null));
	await downloadFromApp(detached.find((file) => file.originalName === "folder-verification.txt"), cookies[0]);
	console.log("Cloud downloads remain available after folder deletion.");

	stage = "signed URL expiry";
	console.log("Waiting for the original 60-second signed URL to expire.");
	const delay = Math.max(0, expiration * 1000 + 3_000 - Date.now());
	await new Promise((resolve) => setTimeout(resolve, delay));
	const expired = await fetch(expiresUrl, {
		headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(30_000),
	});
	assert.ok([400, 401, 403].includes(expired.status));
	await expired.arrayBuffer();
	await downloadFromApp(files[0], cookies[0]);
	console.log("Expired signed URL was rejected. A freshly authorized download still worked.");
} catch (error) {
	originalError("Live verification failed.", { stage, code: error.code ?? error.name });
	process.exitCode = 1;
} finally {
	if (server) await new Promise((resolve) => server.close(resolve));
	try {
		// Remove only objects under the freshly created verification accounts' UUIDs.
		for (const user of users) {
			const keys = await objectsFor(user.id);
			if (keys.length) {
				const { error } = await supabase.storage.from(bucket).remove(keys);
				assert.equal(error, null);
			}
			assert.deepEqual(await objectsFor(user.id), []);
		}
		const ownerId = { in: users.map((user) => user.id) };
		await prisma.file.deleteMany({ where: { ownerId } });
		await prisma.folder.deleteMany({ where: { ownerId } });
		for (const cookie of cookies) {
			const sid = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)).slice(2).split(".")[0];
			await prisma.session.deleteMany({ where: { sid } });
		}
		await prisma.user.deleteMany({ where: { email: { in: emails } } });
		for (const path of temporaryPaths) await rm(path, { force: true });
		assert.deepEqual((await readdir(uploadDirectory)).sort(), initialDisk);
		console.log("Temporary cloud objects, database accounts and sessions were removed.");
	} catch (error) {
		originalError("Verification cleanup needs attention.", {
			code: error.code ?? error.name,
			ownerIds: users.map((user) => user.id),
		});
		process.exitCode = 1;
	} finally {
		sessionStore.stopInterval();
		await prisma.$disconnect();
		console.error = originalError;
	}
}
