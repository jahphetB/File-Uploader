import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir, writeFile, rm } from "node:fs/promises";
import test from "node:test";

test("cloud uploads, authorized signing and failure recovery", {
	skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
	process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
	process.env.APP_ORIGIN = "http://localhost:3000";
	process.env.SESSION_SECRET = randomUUID();
	process.env.NODE_ENV = "test";
	process.env.STORAGE_PROVIDER = "supabase";
	process.env.SUPABASE_URL = "https://storage-test.supabase.co";
	process.env.SUPABASE_SECRET_KEY = "sb_secret_test_only";
	process.env.SUPABASE_STORAGE_BUCKET = "file-uploader";
	const objects = new Map();
	const localPaths = [];
	const signed = [];
	let publicBucket = false;
	let uploadFailure = false;
	let uploadResponseLost = false;
	let signingFailure = false;
	let afterUpload = null;
	const nativeFetch = globalThis.fetch;
	const json = (data, status = 200) => new Response(JSON.stringify(data), {
		status, headers: { "content-type": "application/json" },
	});
	t.mock.method(globalThis, "fetch", async (input, options = {}) => {
		const url = new URL(input);
		if (url.origin !== process.env.SUPABASE_URL) return nativeFetch(input, options);
		const headers = new Headers(options.headers);
		assert.equal(headers.get("apikey"), process.env.SUPABASE_SECRET_KEY);
		const path = url.pathname.replace("/storage/v1", "");
		if (path === "/bucket/file-uploader") return json({ id: "file-uploader", public: publicBucket });
		if (options.method === "GET" && path.startsWith("/object/file-uploader/")) {
			const key = path.slice("/object/file-uploader/".length);
			return objects.has(key)
				? new Response(objects.get(key))
				: json({ code: "NoSuchKey", statusCode: "404", message: "Missing object" }, 400);
		}
		if (options.method === "DELETE" && path === "/object/file-uploader") {
			for (const key of JSON.parse(options.body).prefixes) objects.delete(key);
			return json([]);
		}
		if (path.startsWith("/object/sign/file-uploader/")) {
			if (signingFailure) return json({ message: "Signing failed" }, 503);
			const key = path.slice("/object/sign/file-uploader/".length);
			signed.push({ key, ...JSON.parse(options.body) });
			return json({ signedURL: `/object/sign/file-uploader/${key}?token=test-token` });
		}
		if (options.method === "POST" && path.startsWith("/object/file-uploader/")) {
			assert.equal(headers.get("x-upsert"), "false");
			assert.equal(headers.get("content-type"), "text/plain");
			if (uploadFailure) return json({ message: "Upload failed" }, 503);
			const key = path.slice("/object/file-uploader/".length);
			if (objects.has(key)) return json({ code: "ResourceAlreadyExists", statusCode: "409" }, 409);
			objects.set(key, Buffer.from(options.body));
			if (afterUpload) await afterUpload();
			if (uploadResponseLost) throw new TypeError("Simulated lost response");
			return json({ Key: `file-uploader/${key}`, Id: randomUUID() });
		}
		throw new Error(`Unexpected mocked Storage request ${options.method} ${path}`);
	});
	const { PrismaSessionStore } = await import("@quixo3/prisma-session-store");
	t.mock.method(PrismaSessionStore.prototype, "startInterval", () => {});
	const { prisma } = await import("../src/db/prisma.js");
	const { hashPassword } = await import("../src/services/passwordService.js");
	const { default: app } = await import("../src/app.js");
	const { migrateLocalFile, inventoryLocalFile, verifyMigratedFile } = await import("../src/services/storageMigrationService.js");
	const uploads = new URL("../uploads/", import.meta.url);
	const initialDisk = (await readdir(uploads)).sort();
	const users = [];
	const cookies = [];
	const server = app.listen(0, "127.0.0.1");
	await once(server, "listening");
	const base = `http://127.0.0.1:${server.address().port}`;
	const request = (path, cookie, body) => fetch(base + path, {
		method: body ? "POST" : "GET",
		headers: { origin: process.env.APP_ORIGIN, ...(cookie ? { cookie } : {}) },
		body, redirect: "manual",
	});
	const form = () => {
		const body = new FormData();
		body.append("file", new Blob(["cloud bytes"], { type: "text/plain" }), "cloud.txt");
		return body;
	};
	const errors = [];
	async function localFile(ownerId, folderId = null) {
		const key = randomUUID();
		const path = new URL(key, uploads);
		localPaths.push(path);
		await writeFile(path, "migration bytes");
		return prisma.file.create({ data: {
			ownerId, folderId, originalName: "migration.txt", storageKey: key, mimeType: "text/plain", size: 15,
		} });
	}
	t.mock.method(console, "error", (...args) => errors.push(args));
	try {
		for (let index = 0; index < 2; index++) {
			const password = randomUUID();
			const user = await prisma.user.create({ data: {
				email: `cloud-test-${randomUUID()}@example.invalid`, passwordHash: await hashPassword(password),
			} });
			users.push(user);
			const login = await request("/login", null, new URLSearchParams({ email: user.email, password }));
			assert.equal(login.status, 302);
			cookies.push(login.headers.getSetCookie()[0].split(";")[0]);
		}
		const folder = await prisma.folder.create({ data: { name: "Cloud", ownerId: users[0].id } });

		await t.test("root and folder uploads persist stable locations and remove temporary files", async () => {
			for (const path of ["/files", `/folders/${folder.id}/files`]) {
				assert.equal((await request(path, cookies[0], form())).status, 303);
			}
			const rows = await prisma.file.findMany({ where: { ownerId: users[0].id } });
			assert.equal(rows.length, 2);
			assert.equal(rows.filter((row) => row.folderId === folder.id).length, 1);
			assert.equal(rows.filter((row) => row.folderId === null).length, 1);
			for (const row of rows) {
				assert.equal(row.storageProvider, "SUPABASE");
				assert.equal(row.storageBucket, "file-uploader");
				assert.ok(row.storageKey.startsWith(users[0].id + "/"));
				assert.equal(row.storageUrl, `${process.env.SUPABASE_URL}/storage/v1/object/authenticated/file-uploader/${row.storageKey}`);
				assert.equal(objects.get(row.storageKey).toString(), "cloud bytes");
				assert.equal(row.size, 11);
			}
			assert.deepEqual((await readdir(uploads)).sort(), initialDisk);
		});

		await t.test("only an owner can request a short-lived attachment URL", async () => {
			const row = await prisma.file.findFirst({ where: { ownerId: users[0].id } });
			for (const cookie of [undefined, cookies[1]]) {
				const response = await request(`/files/${row.id}/download`, cookie);
				assert.equal(response.status, cookie ? 404 : 303);
			}
			assert.equal(signed.length, 0);
			const response = await request(`/files/${row.id}/download`, cookies[0]);
			assert.equal(response.status, 303);
			assert.equal(response.headers.get("cache-control"), "no-store");
			assert.equal(response.headers.get("referrer-policy"), "no-referrer");
			const target = new URL(response.headers.get("location"));
			assert.equal(target.origin, process.env.SUPABASE_URL);
			assert.equal(target.searchParams.get("download"), "cloud.txt");
			assert.deepEqual(signed, [{ key: row.storageKey, expiresIn: 60 }]);
			const html = await (await request(`/files/${row.id}`, cookies[0])).text();
			assert.ok(!html.includes("test-token"));
			assert.ok(!html.includes(row.storageKey));
		});

		await t.test("cloud preview returns owned bytes without generating a signed URL", async () => {
			const row = await prisma.file.findFirst({ where: { ownerId: users[0].id } });
			const signsBefore = signed.length;
			const preview = await request(`/files/${row.id}/preview`, cookies[0]);
			assert.equal(preview.status, 200);
			assert.equal(preview.headers.get("cache-control"), "no-store");
			assert.equal(preview.headers.get("content-type"), "application/octet-stream");
			assert.deepEqual(Buffer.from(await preview.arrayBuffer()), objects.get(row.storageKey));
			assert.equal((await request(`/files/${row.id}/preview`, cookies[1])).status, 404);
			assert.equal((await request(`/files/${row.id}/preview`)).status, 303);
			assert.equal(signed.length, signsBefore);
			const contents = objects.get(row.storageKey);
			objects.delete(row.storageKey);
			try {
				assert.equal((await request(`/files/${row.id}/preview`, cookies[0])).status, 404);
			} finally {
				objects.set(row.storageKey, contents);
			}
		});

		await t.test("old local uploads still download when cloud mode is enabled", async () => {
			const key = randomUUID();
			await writeFile(new URL(key, uploads), "legacy bytes");
			const row = await prisma.file.create({ data: {
				ownerId: users[0].id, originalName: "legacy.txt", storageKey: key, mimeType: "text/plain", size: 12,
			} });
			const response = await request(`/files/${row.id}/download`, cookies[0]);
			assert.equal(response.status, 200);
			assert.equal(await response.text(), "legacy bytes");
			assert.equal(row.storageProvider, "LOCAL");
		});

		await t.test("public buckets, failed uploads and lost responses leave no new metadata or temporary files", async () => {
			const rows = await prisma.file.count();
			const keys = [...objects.keys()];
			const disk = (await readdir(uploads)).sort();
			for (const mode of ["public", "failed", "lost"]) {
				publicBucket = mode === "public";
				uploadFailure = mode === "failed";
				uploadResponseLost = mode === "lost";
				assert.equal((await request("/files", cookies[0], form())).status, 500);
				assert.equal(await prisma.file.count(), rows);
				assert.deepEqual([...objects.keys()], keys);
				assert.deepEqual((await readdir(uploads)).sort(), disk);
			}
			publicBucket = uploadFailure = uploadResponseLost = false;
		});

		await t.test("metadata failure after cloud upload removes the object", async () => {
			const rows = await prisma.file.count();
			const keys = [...objects.keys()];
			const disk = (await readdir(uploads)).sort();
			const temporary = await prisma.folder.create({ data: { name: "Removed", ownerId: users[0].id } });
			afterUpload = () => prisma.folder.delete({ where: { id: temporary.id } });
			assert.equal((await request(`/folders/${temporary.id}/files`, cookies[0], form())).status, 404);
			afterUpload = null;
			assert.equal(await prisma.file.count(), rows);
			assert.deepEqual([...objects.keys()], keys);
			assert.deepEqual((await readdir(uploads)).sort(), disk);
		});

		await t.test("a lost metadata response preserves a committed object", async () => {
			const original = prisma.file.create;
			// Prisma delegates expose methods through a proxy without method descriptors.
			prisma.file.create = async (args) => {
				await original(args);
				throw new Error("Simulated lost database response");
			};
			try {
				assert.equal((await request("/files", cookies[0], form())).status, 303);
			} finally {
				prisma.file.create = original;
			}
			const rows = await prisma.file.findMany({ where: { storageProvider: "SUPABASE", ownerId: users[0].id } });
			assert.equal(rows.length, 3);
			assert.ok(rows.every((row) => objects.has(row.storageKey)));
		});

		await t.test("failed signing returns a generic error without a redirect", async () => {
			const row = await prisma.file.findFirst({ where: { storageProvider: "SUPABASE", ownerId: users[0].id } });
			signingFailure = true;
			const response = await request(`/files/${row.id}/download`, cookies[0]);
			assert.equal(response.status, 500);
			assert.equal(response.headers.get("location"), null);
			assert.equal(await response.text(), "Something went wrong. Please try again.");
			signingFailure = false;
			assert.ok(!JSON.stringify(errors).includes(process.env.SUPABASE_SECRET_KEY));
		});

		await t.test("migration preserves metadata and original bytes and reuses a verified copy", async () => {
			const file = await localFile(users[0].id, folder.id);
			const key = `${file.ownerId}/migrated/${file.storageKey}`;
			assert.equal(await migrateLocalFile(file), "migrated");
			const saved = await prisma.file.findUnique({ where: { id: file.id } });
			assert.deepEqual(saved, {
				...file, storageProvider: "SUPABASE", storageKey: key, storageBucket: "file-uploader",
				storageUrl: `${process.env.SUPABASE_URL}/storage/v1/object/authenticated/file-uploader/${key}`,
			});
			assert.equal(await readFile(new URL(file.storageKey, uploads), "utf8"), "migration bytes");
			assert.equal(objects.get(key).toString(), "migration bytes");
			await verifyMigratedFile(saved);
			const count = objects.size;
			assert.equal(await migrateLocalFile(file), "already migrated");
			assert.equal(objects.size, count);
		});

		await t.test("migration resumes after a lost cloud upload response", async () => {
			const file = await localFile(users[0].id);
			uploadResponseLost = true;
			try {
				assert.equal(await migrateLocalFile(file), "migrated");
			} finally {
				uploadResponseLost = false;
			}
		});

		await t.test("database failure leaves a reusable cloud copy and retry completes", async () => {
			const file = await localFile(users[0].id);
			const original = prisma.file.updateMany;
			prisma.file.updateMany = async () => { throw new Error("Simulated database failure"); };
			try {
				await assert.rejects(migrateLocalFile(file));
			} finally {
				prisma.file.updateMany = original;
			}
			assert.equal((await prisma.file.findUnique({ where: { id: file.id } })).storageProvider, "LOCAL");
			assert.equal(objects.get(`${file.ownerId}/migrated/${file.storageKey}`).toString(), "migration bytes");
			const count = objects.size;
			assert.equal(await migrateLocalFile(file), "migrated");
			assert.equal(objects.size, count);
		});

		await t.test("migration rejects a mismatched existing cloud object without changing the row", async () => {
			const file = await localFile(users[0].id);
			const key = `${file.ownerId}/migrated/${file.storageKey}`;
			objects.set(key, Buffer.from("incorrect bytes"));
			await assert.rejects(migrateLocalFile(file), { code: "CLOUD_CONTENT_MISMATCH" });
			assert.deepEqual(await prisma.file.findUnique({ where: { id: file.id } }), file);
			assert.equal(objects.get(key).toString(), "incorrect bytes");
		});

		await t.test("missing or mismatched local sources stop before cloud writes", async () => {
			const missing = await localFile(users[0].id);
			await rm(new URL(missing.storageKey, uploads));
			const wrongSize = await localFile(users[0].id);
			const count = objects.size;
			await assert.rejects(inventoryLocalFile(missing), { code: "ENOENT" });
			await assert.rejects(migrateLocalFile(missing), { code: "ENOENT" });
			await assert.rejects(migrateLocalFile({ ...wrongSize, size: 16 }), { code: "LOCAL_SIZE_MISMATCH" });
			await assert.rejects(migrateLocalFile({ ...wrongSize, storageKey: "../package.json" }), { code: "INVALID_LOCAL_STORAGE_KEY" });
			assert.equal(objects.size, count);
		});

		await t.test("concurrent migrations share a destination and preserve the file", async () => {
			const file = await localFile(users[0].id);
			const count = objects.size;
			const results = await Promise.all([migrateLocalFile(file), migrateLocalFile(file)]);
			assert.deepEqual(results.sort(), ["already migrated", "migrated"]);
			assert.equal(objects.size, count + 1);
			await verifyMigratedFile(await prisma.file.findUnique({ where: { id: file.id } }));
		});

		await t.test("migration reconciles a committed database update whose response was lost", async () => {
			const file = await localFile(users[0].id);
			const original = prisma.file.updateMany;
			prisma.file.updateMany = async (args) => {
				await original(args);
				throw new Error("Simulated lost database response");
			};
			try {
				assert.equal(await migrateLocalFile(file), "already migrated");
			} finally {
				prisma.file.updateMany = original;
			}
			await verifyMigratedFile(await prisma.file.findUnique({ where: { id: file.id } }));
		});
	} finally {
		await new Promise((resolve) => server.close(resolve));
		const ownerId = { in: users.map((user) => user.id) };
		const files = await prisma.file.findMany({ where: { ownerId, storageProvider: "LOCAL" } });
		for (const file of files) await rm(new URL(file.storageKey, uploads), { force: true });
		for (const path of localPaths) await rm(path, { force: true });
		await prisma.file.deleteMany({ where: { ownerId } });
		await prisma.folder.deleteMany({ where: { ownerId } });
		for (const cookie of cookies) {
			const sid = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)).slice(2).split(".")[0];
			await prisma.session.deleteMany({ where: { sid } });
		}
		await prisma.user.deleteMany({ where: { id: ownerId } });
		await prisma.$disconnect();
		assert.deepEqual((await readdir(uploads)).sort(), initialDisk);
	}
});
