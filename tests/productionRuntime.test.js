import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";

test("production readiness and secure sessions behind a trusted proxy", {
	skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
	process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
	process.env.APP_ORIGIN = "https://cloud-storage.example";
	process.env.SESSION_SECRET = randomUUID();
	process.env.NODE_ENV = "production";
	process.env.STORAGE_PROVIDER = "supabase";
	process.env.SUPABASE_URL = "https://test.supabase.co";
	process.env.SUPABASE_SECRET_KEY = "sb_secret_test_only";
	process.env.SUPABASE_STORAGE_BUCKET = "file-uploader";
	process.env.TRUST_PROXY_HOPS = "1";

	const { default: app } = await import("../src/app.js");
	const { prisma } = await import("../src/db/prisma.js");
	const { sessionStore } = await import("../src/middleware/sessionMiddleware.js");
	const { hashPassword } = await import("../src/services/passwordService.js");
	const { getRuntimeSettings } = await import("../src/config/runtime.js");
	const password = randomUUID();
	const user = await prisma.user.create({ data: {
		email: `production-test-${randomUUID()}@example.invalid`, passwordHash: await hashPassword(password),
	} });
	const server = app.listen(0, "127.0.0.1");
	await once(server, "listening");
	const base = `http://127.0.0.1:${server.address().port}`;
	const login = () => fetch(base + "/login", {
		method: "POST", redirect: "manual",
		headers: { origin: process.env.APP_ORIGIN, "x-forwarded-proto": "https" },
		body: new URLSearchParams({ email: user.email, password }),
	});
	try {
		await t.test("readiness checks PostgreSQL without creating a session", async () => {
			const response = await fetch(base + "/healthz");
			assert.equal(response.status, 200);
			assert.deepEqual(await response.json(), { status: "ok" });
			assert.equal(response.headers.get("set-cookie"), null);
			assert.equal(response.headers.get("cache-control"), "no-store");
			const original = prisma.$queryRaw;
			prisma.$queryRaw = async () => { throw new Error("Database unavailable"); };
			try {
				const unavailable = await fetch(base + "/healthz");
				assert.equal(unavailable.status, 503);
				assert.deepEqual(await unavailable.json(), { status: "unavailable" });
			} finally {
				prisma.$queryRaw = original;
			}
		});
		await t.test("trusted HTTPS forwarding permits a Secure session cookie", async () => {
			const response = await login();
			assert.equal(response.status, 302);
			const cookie = response.headers.getSetCookie()[0];
			assert.match(cookie, /^file-uploader\.sid=/);
			assert.match(cookie, /; Secure/);
			assert.match(cookie, /; HttpOnly/);
			assert.match(cookie, /; SameSite=Lax/);
			const files = await fetch(base + "/files", {
				redirect: "manual", headers: { cookie: cookie.split(";")[0], "x-forwarded-proto": "https" },
			});
			assert.equal(files.status, 200);
		});
		await t.test("untrusted forwarding cannot issue a Secure cookie over HTTP", async () => {
			app.set("trust proxy", 0);
			try {
				assert.equal((await login()).headers.get("set-cookie"), null);
			} finally {
				app.set("trust proxy", 1);
			}
		});
		await t.test("invalid production origin or proxy configuration fails early", () => {
			process.env.APP_ORIGIN = "http://cloud-storage.example";
			try {
				assert.throws(getRuntimeSettings, /requires HTTPS/);
			} finally {
				process.env.APP_ORIGIN = "https://cloud-storage.example";
			}
			process.env.TRUST_PROXY_HOPS = "all";
			try {
				assert.throws(getRuntimeSettings, /non-negative integer/);
			} finally {
				process.env.TRUST_PROXY_HOPS = "1";
			}
		});
	} finally {
		await new Promise((resolve) => server.close(resolve));
		sessionStore.stopInterval();
		await prisma.session.deleteMany({ where: { data: { contains: user.id } } });
		await prisma.user.delete({ where: { id: user.id } });
		await prisma.$disconnect();
	}
});
