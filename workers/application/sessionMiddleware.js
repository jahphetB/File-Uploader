import session from "express-session";
import { PrismaSessionStore } from "@quixo3/prisma-session-store";
import { prisma } from "./database.js";

export const SESSION_COOKIE_NAME = "file-uploader.sid";
export const SESSION_COOKIE_OPTIONS = { path: "/", httpOnly: true, sameSite: "lax", secure: true };
export const sessionStore = new PrismaSessionStore(prisma, { checkPeriod: 0, dbRecordIdIsSessionId: true });
export const sessionMiddleware = session({
	name: SESSION_COOKIE_NAME,
	secret: process.env.SESSION_SECRET,
	store: sessionStore,
	resave: false,
	saveUninitialized: false,
	cookie: { ...SESSION_COOKIE_OPTIONS, maxAge: 24 * 60 * 60 * 1000 },
});
