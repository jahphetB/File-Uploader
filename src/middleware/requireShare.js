import { resolveShare, resolveSharedFile } from "../services/shareService.js";

export const shareNotFound = (res) => res.status(404).type("text").send("This share link is unavailable or has expired.");

export async function requireShare(req, res, next) {
	res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "same-origin", "X-Robots-Tag": "noindex, nofollow, noarchive" });
	const share = await resolveShare(req.params.token);
	if (!share) return shareNotFound(res);
	req.share = share;
	return next();
}

export async function requireSharedFile(req, res, next) {
	const file = await resolveSharedFile(req.share, req.params.fileId);
	if (!file) return shareNotFound(res);
	req.ownedFile = file;
	return next();
}
