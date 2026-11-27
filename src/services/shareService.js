import { randomBytes } from "node:crypto";
import { findOwnedShare, saveShare, deleteOwnedShare, findActiveShare, findSharedFolderFile } from "../repositories/shareRepository.js";

export const SHARE_DURATIONS = [1, 7, 30];

export async function getOwnedShare(target) {
	const share = await findOwnedShare(target);
	return share && share.expiresAt > new Date() ? share : null;
}

export function createShare(target, days) {
	if (!SHARE_DURATIONS.includes(days)) throw Object.assign(new Error("Choose 1, 7 or 30 days."), { status: 400 });
	return saveShare({ ...target, token: randomBytes(32).toString("hex"), expiresAt: new Date(Date.now() + days * 86_400_000) });
}

export const revokeShare = (target) => deleteOwnedShare(target);

export async function resolveShare(token) {
	if (!/^[a-f0-9]{64}$/.test(token ?? "")) return null;
	const share = await findActiveShare(token, new Date());
	// Only the shared owner can contribute a file, including inside a shared folder.
	if (!share || (share.file ? share.file.ownerId : share.folder?.ownerId) !== share.ownerId) return null;
	return share;
}

export function resolveSharedFile(share, fileId) {
	if (!fileId) return share.file;
	if (!share.folderId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(fileId)) return null;
	return findSharedFolderFile({ fileId, folderId: share.folderId, ownerId: share.ownerId });
}

export function shareUrl(token) {
	return new URL(`/s/${token}`, process.env.APP_ORIGIN).href;
}
