import app from "./app.js";
import { prisma } from "./db/prisma.js";
import { sessionStore } from "./middleware/sessionMiddleware.js";

const port = Number(process.env.PORT ?? 3000);

const server = app.listen(port, "0.0.0.0", () => {
	console.log(`Server listening on port ${server.address().port}`);
});

let shuttingDown = false;
function shutdown() {
	if (shuttingDown) return;
	shuttingDown = true;
	const timeout = setTimeout(() => server.closeAllConnections(), 30_000);
	timeout.unref();
	server.close(async () => {
		clearTimeout(timeout);
		sessionStore.stopInterval();
		await prisma.$disconnect();
	});
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
