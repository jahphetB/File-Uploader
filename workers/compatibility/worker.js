import { env } from "cloudflare:workers";
import { httpServerHandler } from "cloudflare:node";
import { Readable } from "node:stream";
import { timingSafeEqual, randomUUID } from "node:crypto";
import { extname } from "node:path";
import express from "express";
import multer from "multer";
import passport from "../../src/config/passport.js";
import authRouter from "../../src/routes/authRouter.js";
import homeRouter from "../../src/routes/homeRouter.js";
import { requireSameOrigin } from "../../src/middleware/requireSameOrigin.js";
import { requireAuth } from "../../src/middleware/requireAuth.js";
import { MAX_FILE_SIZE, ALLOWED_FILE_TYPES } from "../../src/config/fileTypes.js";
import { sessionMiddleware } from "./sessionMiddleware.js";
import { prisma, withDatabase } from "./database.js";
import { configureViews } from "./renderViews.js";

const app = express();
app.set("trust proxy", 1);
configureViews(app);
app.use(requireSameOrigin);
app.use(express.urlencoded({ extended: false, limit: "8kb" }));
app.post("/__probe/expire", async (req, res) => {
	const email = req.body.email;
	if (typeof email !== "string" || !email.endsWith("@worker-probe.invalid")) return res.sendStatus(400);
	const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
	if (!user) return res.sendStatus(404);
	await prisma.session.updateMany({ where: { data: { contains: user.id } }, data: { expiresAt: new Date(0) } });
	res.sendStatus(204);
});
app.use(sessionMiddleware);
app.use(passport.initialize());
app.use(passport.session());
app.use((req, res, next) => { res.locals.currentUser = req.user ?? null; next(); });
app.use(authRouter);
app.use(homeRouter);

const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 0, parts: 1 },
	fileFilter(req, file, done) {
		if (ALLOWED_FILE_TYPES.get(extname(file.originalname).toLowerCase()) !== file.mimetype) {
			return done(Object.assign(new Error("Unsupported file type."), { status: 400 }));
		}
		done(null, true);
	},
});
app.get("/files", requireAuth, async (req, res) => {
	res.json(await prisma.file.findMany({ where: { ownerId: req.user.id }, select: { id: true, originalName: true, size: true } }));
});
app.post("/files", requireAuth, upload.single("file"), async (req, res) => {
	if (!req.file) return res.status(400).send("Choose a file.");
	const key = `${req.user.id}/${randomUUID()}`;
	let metadataAttempted = false;
	try {
		await env.FILES.put(key, req.file.buffer, { httpMetadata: { contentType: req.file.mimetype } });
		metadataAttempted = true;
		const file = await prisma.file.create({ data: {
			ownerId: req.user.id, originalName: req.file.originalname,
			storageKey: key, storageBucket: "cloud-storage-compat", storageProvider: "R2",
			storageUrl: `r2://cloud-storage-compat/${key}`, mimeType: req.file.mimetype, size: req.file.size,
		} });
		res.status(201).json({ id: file.id });
	} catch (error) {
		if (metadataAttempted) {
			// A lost insert response must not cause deletion of a committed object's bytes.
			const saved = await prisma.file.findUnique({ where: { storageKey: key } });
			if (saved) return res.status(201).json({ id: saved.id });
		}
		await env.FILES.delete(key);
		throw error;
	}
});
app.get("/files/:fileId/download", requireAuth, async (req, res) => {
	if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(req.params.fileId)) return res.sendStatus(404);
	const file = await prisma.file.findFirst({ where: { id: req.params.fileId, ownerId: req.user.id } });
	if (!file) return res.sendStatus(404);
	const object = await env.FILES.get(file.storageKey);
	if (!object) return res.sendStatus(404);
	res.attachment(file.originalName);
	res.type(file.mimeType);
	res.set("Content-Length", String(object.size));
	Readable.fromWeb(object.body).on("error", (error) => res.destroy(error)).pipe(res);
});

// Only synthetic compatibility accounts are removed. Existing source data is never connected.
app.post("/__probe/cleanup", async (req, res) => {
	const users = await prisma.user.findMany({ where: { email: { endsWith: "@worker-probe.invalid" } }, select: { id: true } });
	for (const user of users) {
		const files = await prisma.file.findMany({ where: { ownerId: user.id } });
		for (const file of files) await env.FILES.delete(file.storageKey);
		await prisma.file.deleteMany({ where: { ownerId: user.id } });
		await prisma.session.deleteMany({ where: { data: { contains: user.id } } });
		await prisma.user.delete({ where: { id: user.id } });
	}
	res.json({ removed: users.length });
});
app.use((error, req, res, next) => {
	if (res.headersSent) return next(error);
	console.error("Compatibility request failed", { path: req.path, code: error.code ?? error.name });
	res.status(error instanceof multer.MulterError || error.status === 400 ? 400 : 500).send("Request failed.");
});
app.listen(3000);
const handler = httpServerHandler({ port: 3000 });

function authorized(request) {
	const actual = Buffer.from(request.headers.get("authorization") ?? "");
	const expected = Buffer.from(`Bearer ${env.PROBE_TOKEN}`);
	return !!env.PROBE_TOKEN && actual.length === expected.length && timingSafeEqual(actual, expected);
}
export default {
	async fetch(request, bindings, context) {
		if (!authorized(request)) return new Response("Not found.", { status: 404 });
		const path = new URL(request.url).pathname;
		if (path.startsWith("/styles/") || path.startsWith("/scripts/")) return bindings.ASSETS.fetch(request);
		return withDatabase(bindings.DB, () => handler.fetch(request, bindings, context));
	},
};
