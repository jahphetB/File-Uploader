import express from "express";
import { fileURLToPath } from "node:url";
import homeRouter from "./routes/homeRouter.js";
import authRouter from "./routes/authRouter.js";
import passport from "./config/passport.js";
import { sessionMiddleware } from "./middleware/sessionMiddleware.js";
import { requireSameOrigin } from "./middleware/requireSameOrigin.js";
import fileRouter from "./routes/fileRouter.js";
import folderRouter from "./routes/folderRouter.js";
import shareRouter from "./routes/shareRouter.js";
import { getRuntimeSettings } from "./config/runtime.js";
import { prisma } from "./db/prisma.js";

const app = express();
app.set("trust proxy", getRuntimeSettings().trustProxyHops);

const viewsDirectory = fileURLToPath(new URL("./views/", import.meta.url));
const publicDirectory = fileURLToPath(new URL("../public/", import.meta.url));
const stylesDirectory = fileURLToPath(new URL("./styles/", import.meta.url));

app.set("view engine", "ejs");
app.set("views", viewsDirectory);

app.use(requireSameOrigin);

app.use(express.urlencoded({ extended: false }));
app.use(express.static(publicDirectory));
app.use("/styles", express.static(stylesDirectory));

app.get("/healthz", async (req, res) => {
	res.set("Cache-Control", "no-store");
	try {
		await prisma.$queryRaw`SELECT 1`;
		return res.json({ status: "ok" });
	} catch {
		return res.status(503).json({ status: "unavailable" });
	}
});

app.use(sessionMiddleware);
app.use(passport.initialize());
app.use(passport.session());

app.use((req, res, next) => {
	res.locals.currentUser = req.user ?? null;
	next();
});

app.use("/", authRouter);
app.use("/", homeRouter);
app.use("/files", fileRouter);
app.use("/folders", folderRouter);
app.use("/s", shareRouter);

app.use((error, req, res, next) => {
	console.error("Request failed:", req.method, req.path, error);

	if (res.headersSent) {
		return next(error);
	}

	return res.status(500).type("text").send(
		"Something went wrong. Please try again.",
	);
});

export default app;
