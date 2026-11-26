import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, readdir, readFile, rm, writeFile } from "node:fs/promises";
import test from "node:test";

// Supply a migrated, disposable database. The regular test command skips this suite.
test("folder upload routes and failure cleanup", {
	skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
	process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
	process.env.APP_ORIGIN = "http://localhost:3000";
	process.env.SESSION_SECRET = randomUUID();
	process.env.NODE_ENV = "test";

	const { PrismaSessionStore } = await import("@quixo3/prisma-session-store");
	// Session expiration scheduling is outside the scope of these route tests.
	t.mock.method(PrismaSessionStore.prototype, "startInterval", () => {});
	const { default: app } = await import("../src/app.js");
	const { prisma } = await import("../src/db/prisma.js");
	const { hashPassword } = await import("../src/services/passwordService.js");
	const { saveUploadedFile } = await import("../src/services/fileService.js");
	const uploads = new URL("../uploads/", import.meta.url);
	const before = (await readdir(uploads)).sort();
	const users = [];
	const cookies = [];
	const password = randomUUID();
	const server = app.listen(0, "127.0.0.1");
	await once(server, "listening");
	const base = `http://127.0.0.1:${server.address().port}`;
	const request = (path, { cookie, body, origin = process.env.APP_ORIGIN } = {}) => fetch(base + path, {
		method: body ? "POST" : "GET",
		headers: { origin, ...(cookie ? { cookie } : {}) },
		body,
		redirect: "manual",
	});
	const form = (contents = "folder contents", name = "folder.txt", type = "text/plain") => {
		const body = new FormData();
		body.append("file", new Blob([contents], { type }), name);
		return body;
	};
	const inventory = async () => ({
		disk: (await readdir(uploads)).sort(),
		rows: await prisma.file.count(),
	});

	try {
		for (let index = 0; index < 2; index++) {
			const user = await prisma.user.create({ data: {
				email: `folder-test-${randomUUID()}@example.invalid`,
				passwordHash: await hashPassword(password),
			} });
			users.push(user);
			const login = await request("/login", { body: new URLSearchParams({ email: user.email, password }) });
			assert.equal(login.status, 302);
			cookies.push(login.headers.getSetCookie()[0].split(";")[0]);
		}
		const created = await request("/folders", {
			cookie: cookies[0], body: new URLSearchParams({ name: " Documents " }),
		});
		assert.equal(created.status, 303);
		const folderPath = created.headers.get("location");
		const folderId = folderPath.split("/").at(-1);

		await t.test("root uploads remain unfiled and folder uploads appear in both views", async () => {
			assert.equal((await request("/files", { cookie: cookies[0], body: form("root", "root.txt") })).status, 303);
			const upload = await request(`${folderPath}/files`, { cookie: cookies[0], body: form() });
			assert.equal(upload.status, 303);
			assert.equal(upload.headers.get("location"), folderPath);
			const rows = await prisma.file.findMany({ where: { ownerId: users[0].id } });
			assert.equal(rows.find((row) => row.originalName === "root.txt").folderId, null);
			const folderFile = rows.find((row) => row.originalName === "folder.txt");
			assert.equal(folderFile.folderId, folderId);
			assert.equal(await readFile(new URL(folderFile.storageKey, uploads), "utf8"), "folder contents");
			const folderPage = await request(folderPath, { cookie: cookies[0] });
			assert.equal(folderPage.status, 200);
			assert.equal(folderPage.headers.get("cache-control"), "no-store");
			const html = await folderPage.text();
			assert.match(html, /folder\.txt/);
			assert.doesNotMatch(html, /root\.txt/);
			const all = await (await request("/files", { cookie: cookies[0] })).text();
			assert.match(all, /folder\.txt/);
			assert.match(all, /root\.txt/);
			assert.match(all, /Unfiled/);
			assert.match(all, /Documents/);
			assert.doesNotMatch(await (await request("/files", { cookie: cookies[1] })).text(), /folder\.txt|root\.txt/);
		});

		await t.test("anonymous, foreign, missing and malformed targets write no uploads", async () => {
			const initial = await inventory();
			assert.equal((await request(`${folderPath}/files`, { body: form() })).status, 303);
			for (const path of [folderPath, `/folders/${randomUUID()}`, "/folders/invalid"]) {
				for (const body of [undefined, form()]) {
					const response = await request(path + (body ? "/files" : ""), { cookie: cookies[1], body });
					assert.equal(response.status, 404);
					assert.equal(await response.text(), "Folder not found.");
				}
			}
			assert.deepEqual(await inventory(), initial);
		});

		await t.test("folder validation errors retain folder context and clean partial uploads", async () => {
			const initial = await inventory();
			for (const [body, expected] of [
				[new FormData(), 400],
				[form("bad", "bad.exe", "application/octet-stream"), 400],
				[form("x".repeat(10_000_001)), 413],
			]) {
				const response = await request(`${folderPath}/files`, { cookie: cookies[0], body });
				assert.equal(response.status, expected);
				assert.match(await response.text(), new RegExp(`action="${folderPath}/files"`));
			}
			assert.equal((await request(`${folderPath}/files`, { cookie: cookies[0], body: form(), origin: "https://untrusted.example" })).status, 403);
			assert.deepEqual(await inventory(), initial);
		});

		await t.test("metadata failures and a folder removed during upload clean the disk file", async () => {
			const existing = await prisma.file.findFirst({ where: { ownerId: users[0].id } });
			const temporary = await prisma.folder.create({ data: { ownerId: users[0].id, name: "Temporary" } });
			await prisma.folder.delete({ where: { id: temporary.id } });
			const initial = await inventory();
			for (const [owner, folder, key, expected] of [
				[users[0].id, folderId, existing.storageKey, "P2002"],
				[users[0].id, temporary.id, randomUUID(), "P2025"],
				[users[1].id, folderId, randomUUID(), "P2025"],
			]) {
				const path = new URL(randomUUID(), uploads);
				await writeFile(path, "cleanup");
				await assert.rejects(saveUploadedFile(
					owner,
					{ originalname: "cleanup.txt", filename: key, path, mimetype: "text/plain", size: 7 },
					folder,
				), { code: expected });
				await assert.rejects(access(path), { code: "ENOENT" });
			}
			assert.deepEqual(await inventory(), initial);
		});
	} finally {
		await new Promise((resolve) => server.close(resolve));
		const ownerId = { in: users.map((user) => user.id) };
		const files = await prisma.file.findMany({ where: { ownerId } });
		for (const file of files) await rm(new URL(file.storageKey, uploads), { force: true });
		await prisma.file.deleteMany({ where: { ownerId } });
		await prisma.folder.deleteMany({ where: { ownerId } });
		for (const cookie of cookies) {
			const sid = decodeURIComponent(cookie.slice(cookie.indexOf("=") + 1)).slice(2).split(".")[0];
			await prisma.session.deleteMany({ where: { sid } });
		}
		await prisma.user.deleteMany({ where: { id: ownerId } });
		await prisma.$disconnect();
		assert.deepEqual((await readdir(uploads)).sort(), before);
	}
});
