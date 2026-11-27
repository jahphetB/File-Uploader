import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { rm } from "node:fs/promises";
import test from "node:test";
import { verifySharing } from "./helpers/sharingFlows.js";

test("file and folder share routes enforce ownership, scope, expiry and revocation", { skip: !process.env.TEST_DATABASE_URL }, async (t) => {
	process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
	process.env.APP_ORIGIN = "http://localhost:3000";
	process.env.SESSION_SECRET = randomUUID();
	process.env.NODE_ENV = "test";
	process.env.STORAGE_PROVIDER = "local";
	const { PrismaSessionStore } = await import("@quixo3/prisma-session-store");
	t.mock.method(PrismaSessionStore.prototype, "startInterval", () => {});
	const { default: app } = await import("../src/app.js");
	const { prisma } = await import("../src/db/prisma.js");
	const accounts = [];
	const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
	try {
		const passed = await verifySharing({ base: `http://127.0.0.1:${server.address().port}`, origin: process.env.APP_ORIGIN, accounts,
			expireLink: (token) => prisma.shareLink.update({ where: { token }, data: { expiresAt: new Date(0) } }),
		});
		assert.equal(passed.length, 7);
	} finally {
		await new Promise((resolve) => server.close(resolve));
		const users = await prisma.user.findMany({ where: { email: { in: accounts } }, select: { id: true } });
		const ownerId = { in: users.map((user) => user.id) };
		const files = await prisma.file.findMany({ where: { ownerId } });
		for (const file of files) await rm(new URL(`../uploads/${file.storageKey}`, import.meta.url), { force: true });
		await prisma.file.deleteMany({ where: { ownerId } });
		await prisma.folder.deleteMany({ where: { ownerId } });
		for (const user of users) await prisma.session.deleteMany({ where: { data: { contains: user.id } } });
		await prisma.user.deleteMany({ where: { id: ownerId } });
		await prisma.$disconnect();
	}
});
