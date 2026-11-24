import { prisma } from "../src/db/prisma.js";

try {
	const [users, sessions] = await Promise.all([
		prisma.user.count(),
		prisma.session.count(),
	]);

	console.log("Database connected.", { users, sessions });
} catch (error) {
	console.error("Database check failed:", error.message);
	process.exitCode = 1;
} finally {
	await prisma.$disconnect();
}