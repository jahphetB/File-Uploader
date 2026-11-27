import { env } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";
import express from "express";
import passport from "../../src/config/passport.js";
import authRouter from "../../src/routes/authRouter.js";
import homeRouter from "../../src/routes/homeRouter.js";
import fileRouter from "../../src/routes/fileRouter.js";
import folderRouter from "../../src/routes/folderRouter.js";
import { requireSameOrigin } from "../../src/middleware/requireSameOrigin.js";
import { requireAuth } from "../../src/middleware/requireAuth.js";
import { requireOwnedFile } from "../../src/middleware/requireOwnedFile.js";
import { fileIdValidators } from "../../src/validators/fileValidators.js";
import { sessionMiddleware } from "../compatibility/sessionMiddleware.js";
import { configureViews } from "../compatibility/renderViews.js";
import { withDatabase } from "../compatibility/database.js";
import { downloadFile } from "./downloadController.js";
import { timingSafeEqual } from "node:crypto";

const app = express();
app.set("trust proxy", 1);
configureViews(app);
app.use(requireSameOrigin);
app.use(express.urlencoded({ extended: false, limit: "8kb" }));
app.post("/__deployment/legacy", async (req, res) => {
	if (!req.body.email?.endsWith("@cloud-storage-test.invalid") || !/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/.test(req.body.passwordHash ?? "")) return res.sendStatus(400);
	const { prisma } = await import("../compatibility/database.js");
	const user = await prisma.user.create({ data: { email: req.body.email, passwordHash: req.body.passwordHash }, select: { id: true } });
	res.status(201).json(user);
});
app.post("/__deployment/state", async (req, res) => {
	const { prisma } = await import("../compatibility/database.js");
	const user = await prisma.user.findUnique({ where: { email: req.body.email }, select: { id: true, email: true } });
	if (!user || !user.email.endsWith("@cloud-storage-test.invalid")) return res.sendStatus(404);
	const files = await prisma.file.findMany({ where: { ownerId: user.id }, select: { id: true, originalName: true, size: true, folderId: true } });
	const objects = await env.FILES.list({ prefix: `${user.id}/` });
	const reservations = await env.DB.prepare('SELECT COUNT(*) AS count FROM UploadReservation WHERE ownerId = ?').bind(user.id).first();
	res.json({ ownerId: user.id, files, r2Objects: objects.objects.length, truncated: objects.truncated, reservations: reservations.count });
});
app.post("/__deployment/cleanup", async (req, res) => {
	const { prisma } = await import("../compatibility/database.js");
	const users = await prisma.user.findMany({ where: { email: { endsWith: "@cloud-storage-test.invalid" } }, select: { id: true } });
	for (const user of users) {
		let cursor;
		do {
			const objects = await env.FILES.list({ prefix: `${user.id}/`, cursor });
			if (objects.objects.length) await env.FILES.delete(objects.objects.map((object) => object.key));
			cursor = objects.truncated ? objects.cursor : undefined;
		} while (cursor);
		await env.DB.batch([
			env.DB.prepare('DELETE FROM File WHERE ownerId = ?').bind(user.id),
			env.DB.prepare('DELETE FROM Folder WHERE ownerId = ?').bind(user.id),
			env.DB.prepare('DELETE FROM Session WHERE data LIKE ?').bind(`%${user.id}%`),
			env.DB.prepare('DELETE FROM UploadReservation WHERE ownerId = ?').bind(user.id),
			env.DB.prepare('DELETE FROM User WHERE id = ?').bind(user.id),
		]);
	}
	res.json({ removed: users.length });
});
app.get("/healthz", async (req, res) => {
	res.set("Cache-Control", "no-store");
	try { await env.DB.prepare("SELECT 1").first(); res.json({ status: "ok" }); }
	catch { res.status(503).json({ status: "unavailable" }); }
});
app.use(sessionMiddleware);
app.use(passport.initialize());
app.use(passport.session());
app.use((req, res, next) => { res.locals.currentUser = req.user ?? null; next(); });
app.use(authRouter);
app.use(homeRouter);
app.get("/files/:fileId/download", requireAuth, fileIdValidators, requireOwnedFile, downloadFile);
app.use("/files", fileRouter);
app.use("/folders", folderRouter);
app.use((error, req, res, next) => {
	if (res.headersSent) return next(error);
	console.error("Request failed", { path: req.path, code: error.code ?? error.name });
	res.status(error.status === 413 ? 413 : 500).type("text").send(
		error.status === 413 ? error.message : "Something went wrong. Please try again.",
	);
});
app.listen(3000);
const handler = httpServerHandler({ port: 3000 });
let activeBufferedRequests = 0;

async function rateLimit(request, database, route) {
	const now = Date.now();
	const category = request.method === "POST" && route === "/register" ? "register"
		: request.method === "POST" && route === "/login" ? "login"
		: request.method === "POST" && route.endsWith("/files") ? "upload" : "read";
	const limits = { register: [20, 10], login: [3000, 60], upload: [100, 20], read: [10000, 300] }[category];
	const ipBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(request.headers.get("cf-connecting-ip") ?? "local"));
	const ip = Array.from(new Uint8Array(ipBytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
	const day = Math.floor(now / 86_400_000);
	const window = Math.floor(now / 600_000);
	const results = await database.batch([
		database.prepare('INSERT INTO RateLimit (key, hits, expiresAt) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET hits = hits + 1 WHERE hits < ?').bind(`${category}:day:${day}`, (day + 1) * 86_400_000, limits[0]),
		database.prepare('INSERT INTO RateLimit (key, hits, expiresAt) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET hits = hits + 1 WHERE hits < ?').bind(`${category}:ip:${ip}:${window}`, (window + 1) * 600_000, limits[1]),
	]);
	return results.every((result) => result.meta.changes === 1);
}

function releaseAfterResponse(response, release) {
	if (!response.body) { release(); return response; }
	const reader = response.body.getReader();
	return new Response(new ReadableStream({
		async pull(controller) {
			try {
				const chunk = await reader.read();
				if (chunk.done) { release(); controller.close(); } else controller.enqueue(chunk.value);
			} catch (error) { release(); controller.error(error); }
		},
		async cancel(reason) { try { await reader.cancel(reason); } finally { release(); } },
	}), response);
}

export default {
	async fetch(request, bindings, context) {
		const route = new URL(request.url).pathname;
		const received = Buffer.from(request.headers.get("x-deployment-token") ?? "");
		const expected = Buffer.from(bindings.DEPLOYMENT_TOKEN ?? "");
		const deploymentAccess = expected.length > 0 && received.length === expected.length && timingSafeEqual(received, expected);
		if (route.startsWith("/__deployment/") && !deploymentAccess) return new Response("Not found.", { status: 404 });
		if (bindings.MAINTENANCE === "true" && !deploymentAccess && route !== "/healthz") return new Response("Cloud Storage is being prepared. Please check back shortly.", { status: 503, headers: { "Cache-Control": "no-store" } });
		if (route.startsWith("/styles/") || route.startsWith("/scripts/") || route.startsWith("/images/")) return bindings.ASSETS.fetch(request);
		if (route !== "/healthz" && !deploymentAccess && !await rateLimit(request, bindings.DB, route)) return new Response("Request limit reached. Please try again later.", { status: 429, headers: { "Retry-After": "600", "Cache-Control": "no-store" } });
		const buffered = request.method === "POST" && ["/login", "/register"].includes(route)
			|| request.method === "POST" && route.endsWith("/files") || route.endsWith("/preview");
		if (buffered && activeBufferedRequests >= 2) return new Response("The app is busy. Please try again shortly.", { status: 429 });
		if (buffered) activeBufferedRequests++;
		let released = false;
		const release = () => { if (!released && buffered) { activeBufferedRequests--; released = true; } };
		try {
			const response = await withDatabase(bindings.DB, () => handler.fetch(request, bindings, context));
			return buffered ? releaseAfterResponse(response, release) : response;
		} catch (error) { release(); console.error("Worker request failed", { code: error.name }); return new Response("Something went wrong. Please try again.", { status: 500 }); }
	},
	async scheduled(event, bindings) {
		const now = Date.now();
		await bindings.DB.batch([
			bindings.DB.prepare("DELETE FROM Session WHERE expiresAt <= ? OR julianday(expiresAt) <= julianday('now')").bind(now),
			bindings.DB.prepare('DELETE FROM RateLimit WHERE expiresAt <= ?').bind(now),
		]);
		const pending = await bindings.DB.prepare('SELECT id, storageKey FROM UploadReservation WHERE createdAt < ? LIMIT 20').bind(now - 30 * 60_000).all();
		for (const entry of pending.results) {
			const file = await bindings.DB.prepare('SELECT id FROM File WHERE storageKey = ?').bind(entry.storageKey).first();
			if (!file) await bindings.FILES.delete(entry.storageKey);
			await bindings.DB.prepare('DELETE FROM UploadReservation WHERE id = ?').bind(entry.id).run();
		}
	},
};
