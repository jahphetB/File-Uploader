import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { access, readdir, readFile, rm, writeFile } from "node:fs/promises";
import test from "node:test";

// Supply a migrated, disposable database. The regular test command skips this suite.
test("folder operations, upload routes and failure cleanup", {
	skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
	process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
	process.env.APP_ORIGIN = "http://localhost:3000";
	process.env.SESSION_SECRET = randomUUID();
	process.env.NODE_ENV = "test";
	process.env.STORAGE_PROVIDER = "local";

	const { PrismaSessionStore } = await import("@quixo3/prisma-session-store");
	// Session expiration scheduling is outside the scope of these route tests.
	t.mock.method(PrismaSessionStore.prototype, "startInterval", () => {});
	const { default: app } = await import("../src/app.js");
	const { prisma } = await import("../src/db/prisma.js");
	const { hashPassword } = await import("../src/services/passwordService.js");
	const { saveUploadedFile } = await import("../src/services/fileService.js");
	const { deleteUserFolder } = await import("../src/services/folderService.js");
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

		await t.test("owned file details and attachment downloads work for folder and unfiled uploads", async () => {
			const files = await prisma.file.findMany({ where: { ownerId: users[0].id } });
			for (const file of files) {
				const details = await request(`/files/${file.id}`, { cookie: cookies[0] });
				assert.equal(details.status, 200);
				assert.equal(details.headers.get("cache-control"), "no-store");
				const html = await details.text();
				assert.match(html, new RegExp(file.originalName));
				assert.ok(html.includes(`${file.size} bytes`));
				assert.ok(html.includes(file.createdAt.toISOString()));
				assert.ok(html.includes(`/files/${file.id}/download`));
				assert.ok(html.includes(`/files/${file.id}/preview`));
				assert.ok(!html.includes(file.storageKey));
				const preview = await request(`/files/${file.id}/preview`, { cookie: cookies[0] });
				assert.equal(preview.status, 200);
				assert.equal(preview.headers.get("cache-control"), "no-store");
				assert.equal(preview.headers.get("content-type"), "application/octet-stream");
				assert.equal(preview.headers.get("content-disposition"), "attachment");
				assert.equal(preview.headers.get("x-content-type-options"), "nosniff");
				assert.equal(preview.headers.get("content-security-policy"), "sandbox; default-src 'none'");
				assert.deepEqual(Buffer.from(await preview.arrayBuffer()), await readFile(new URL(file.storageKey, uploads)));
				const download = await request(`/files/${file.id}/download`, { cookie: cookies[0] });
				assert.equal(download.status, 200);
				assert.ok([
					`attachment; filename=${file.originalName}`,
					`attachment; filename="${file.originalName}"`,
				].includes(download.headers.get("content-disposition")));
				assert.equal(download.headers.get("content-type"), "application/octet-stream");
				assert.equal(download.headers.get("cache-control"), "no-store");
				assert.equal(download.headers.get("x-content-type-options"), "nosniff");
				assert.deepEqual(Buffer.from(await download.arrayBuffer()), await readFile(new URL(file.storageKey, uploads)));
				assert.equal((await request(`/uploads/${file.storageKey}`)).status, 404);
			}
			assert.match(await (await request(folderPath, { cookie: cookies[0] })).text(), /class="file-name" href="\/files\//);
		});

		await t.test("file details and downloads reject direct anonymous and cross-user requests", async () => {
			const file = await prisma.file.findFirst({ where: { ownerId: users[0].id } });
			for (const suffix of ["", "/download", "/preview"]) {
				const anonymous = await request(`/files/${file.id}${suffix}`);
				assert.equal(anonymous.status, 303);
				assert.equal(anonymous.headers.get("location"), "/login");
				for (const id of [file.id, randomUUID(), "invalid"]) {
					const response = await request(`/files/${id}${suffix}`, { cookie: cookies[1] });
					assert.equal(response.status, 404);
					assert.equal(await response.text(), "File not found.");
				}
			}
		});

		await t.test("details escape filenames and a missing disk file returns a safe 404", async () => {
			const file = await prisma.file.create({ data: {
				ownerId: users[0].id,
				originalName: "<script>alert(1)</script>.txt",
				storageKey: randomUUID(), mimeType: "text/plain", size: 12,
			} });
			try {
				const html = await (await request(`/files/${file.id}`, { cookie: cookies[0] })).text();
				assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;.txt"));
				assert.doesNotMatch(html, /<script>/);
				const download = await request(`/files/${file.id}/download`, { cookie: cookies[0] });
				assert.equal(download.status, 404);
				assert.equal(await download.text(), "File not found.");
				const preview = await request(`/files/${file.id}/preview`, { cookie: cookies[0] });
				assert.equal(preview.status, 404);
				assert.equal(await preview.text(), "File not found.");
			} finally {
				await prisma.file.delete({ where: { id: file.id } });
			}
		});

		await t.test("preview rejects unsupported types, oversized records and unsafe local keys", async () => {
			for (const [originalName, mimeType, size, storageKey, status] of [
				["unsafe.html", "text/html", 10, randomUUID(), 415],
				["large.txt", "text/plain", 10_000_001, randomUUID(), 413],
				["path.txt", "text/plain", 10, "../package.json", 404],
			]) {
				const file = await prisma.file.create({ data: { ownerId: users[0].id, originalName, mimeType, size, storageKey } });
				try {
					assert.equal((await request(`/files/${file.id}/preview`, { cookie: cookies[0] })).status, status);
				} finally {
					await prisma.file.delete({ where: { id: file.id } });
				}
			}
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

		await t.test("rename validates names, preserves files and updates folder labels", async () => {
			const edit = await request(`${folderPath}/edit`, { cookie: cookies[0] });
			assert.equal(edit.status, 200);
			assert.match(await edit.text(), /value="Documents"/);
			for (const name of ["   ", "x".repeat(81), "a\u0000b"]) {
				const response = await request(`${folderPath}/rename`, {
					cookie: cookies[0], body: new URLSearchParams({ name }),
				});
				assert.equal(response.status, 400);
				assert.match(await response.text(), /id="folder-rename-error"/);
				assert.equal((await prisma.folder.findUnique({ where: { id: folderId } })).name, "Documents");
			}
			for (const name of ["x".repeat(80), " Reports "]) {
				const response = await request(`${folderPath}/rename`, {
					cookie: cookies[0], body: new URLSearchParams({ name }),
				});
				assert.equal(response.status, 303);
				assert.equal(response.headers.get("location"), folderPath);
				assert.equal((await prisma.folder.findUnique({ where: { id: folderId } })).name, name.trim());
			}
			const all = await (await request("/files", { cookie: cookies[0] })).text();
			assert.match(all, /Reports/);
			assert.match(all, /folder\.txt/);
			assert.match(await (await request("/folders", { cookie: cookies[0] })).text(), /Reports/);
		});

		await t.test("rename and delete reject anonymous, foreign and invalid targets", async () => {
			for (const action of ["rename", "delete"]) {
				assert.equal((await request(`${folderPath}/${action}`, { body: new URLSearchParams({ name: "Changed" }) })).status, 303);
				assert.equal((await request(`${folderPath}/${action}`, {
					cookie: cookies[0], body: new URLSearchParams({ name: "Changed" }), origin: "https://untrusted.example",
				})).status, 403);
			}
			for (const path of [folderPath, `/folders/${randomUUID()}`, "/folders/invalid"]) {
				for (const action of ["edit", "rename", "delete"]) {
					const response = await request(`${path}/${action}`, {
					cookie: cookies[1],
					body: action === "edit" ? undefined : new URLSearchParams({ name: "Changed" }),
				});
					assert.equal(response.status, 404);
					assert.equal(await response.text(), "Folder not found.");
				}
			}
			assert.equal((await prisma.folder.findUnique({ where: { id: folderId } })).name, "Reports");
		});

		await t.test("deleting a populated folder keeps its records and bytes as Unfiled", async () => {
			const files = await prisma.file.findMany({ where: { folderId } });
			const response = await request(`${folderPath}/delete`, {
				cookie: cookies[0], body: new URLSearchParams(),
			});
			assert.equal(response.status, 303);
			assert.equal(response.headers.get("location"), "/folders");
			assert.equal(await prisma.folder.findUnique({ where: { id: folderId } }), null);
			for (const file of files) {
				assert.deepEqual(await prisma.file.findUnique({ where: { id: file.id } }), { ...file, folderId: null });
				assert.equal(await readFile(new URL(file.storageKey, uploads), "utf8"), "folder contents");
				const download = await request(`/files/${file.id}/download`, { cookie: cookies[0] });
				assert.equal(download.status, 200);
				assert.equal(await download.text(), "folder contents");
			}
			const html = await (await request("/files", { cookie: cookies[0] })).text();
			assert.match(html, /folder\.txt/);
			assert.match(html, /Unfiled/);
			assert.doesNotMatch(html, /Reports/);
			assert.equal((await request(folderPath, { cookie: cookies[0] })).status, 404);
			assert.equal((await request(`${folderPath}/delete`, { cookie: cookies[0], body: new URLSearchParams() })).status, 404);
		});

		await t.test("concurrent upload and deletion leave each stored file consistent", async () => {
			for (let attempt = 0; attempt < 3; attempt++) {
				const folder = await prisma.folder.create({ data: { name: "Concurrent", ownerId: users[0].id } });
				const key = randomUUID();
				const path = new URL(key, uploads);
				await writeFile(path, "concurrent");
				const [upload, deletion] = await Promise.allSettled([
					saveUploadedFile(users[0].id, { originalname: "concurrent.txt", filename: key, path, mimetype: "text/plain", size: 10 }, folder.id),
					deleteUserFolder({ ownerId: users[0].id, folderId: folder.id }),
				]);
				assert.equal(deletion.status, "fulfilled");
				assert.equal(deletion.value, true);
				const file = await prisma.file.findUnique({ where: { storageKey: key } });
				if (upload.status === "fulfilled") {
					assert.equal(file.folderId, null);
					assert.equal(await readFile(path, "utf8"), "concurrent");
				} else {
					assert.ok(["P2025", "P2003"].includes(upload.reason.code));
					assert.equal(file, null);
					await assert.rejects(access(path), { code: "ENOENT" });
				}
			}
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
