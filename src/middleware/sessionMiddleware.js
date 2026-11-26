import session from "express-session";
import { PrismaSessionStore } from "@quixo3/prisma-session-store";
import { prisma } from "../db/prisma.js";

const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret) {
	throw new Error("SESSION_SECRET is required.");
}

export const SESSION_COOKIE_NAME = "file-uploader.sid";

export const SESSION_COOKIE_OPTIONS = {
	path: "/",
	httpOnly: true,
	sameSite: "lax",
	secure: process.env.NODE_ENV === "production",
};

export const sessionStore = new PrismaSessionStore(prisma, {
	checkPeriod: 2 * 60 * 1000,
	dbRecordIdIsSessionId: true,
});

export const sessionMiddleware = session({
	name: SESSION_COOKIE_NAME,
	secret: sessionSecret,
	resave: false,
	saveUninitialized: false,
	store: sessionStore,
	cookie: {
		...SESSION_COOKIE_OPTIONS,
		maxAge: 24 * 60 * 60 * 1000,
	},
});
