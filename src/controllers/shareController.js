import { matchedData, validationResult } from "express-validator";
import { getOwnedShare, createShare, revokeShare, shareUrl } from "../services/shareService.js";
import { listUserFiles } from "../services/fileService.js";
import { MAX_FILE_SIZE, PREVIEW_TYPES } from "../config/fileTypes.js";

function target(req) {
	return { ownerId: req.user.id, ...(req.ownedFile ? { fileId: req.ownedFile.id } : { folderId: req.folder.id }) };
}

function action(req) {
	return req.ownedFile ? `/files/${req.ownedFile.id}/share` : `/folders/${req.folder.id}/share`;
}

export async function showShareSettings(req, res, { status = 200, error = null } = {}) {
	res.set({ "Cache-Control": "no-store", "Referrer-Policy": "same-origin" });
	res.vary("X-Share-Dialog");
	const shareLink = await getOwnedShare(target(req));
	return res.status(status).render(req.get("X-Share-Dialog") === "1" ? "shares/settings" : "shares/manage", {
		title: req.ownedFile ? "Share file" : "Share folder",
		itemName: req.ownedFile?.originalName ?? req.folder.name,
		itemType: req.ownedFile ? "file" : "folder",
		shareAction: action(req), shareLink, shareUrl: shareLink ? shareUrl(shareLink.token) : null, error,
	});
}

export async function submitShare(req, res) {
	if (!validationResult(req).isEmpty()) return showShareSettings(req, res, { status: 400, error: "Choose 1, 7 or 30 days." });
	await createShare(target(req), Number(matchedData(req).days));
	if (req.get("X-Share-Dialog") === "1") return showShareSettings(req, res);
	return res.redirect(303, action(req));
}

export async function submitRevokeShare(req, res) {
	await revokeShare(target(req));
	if (req.get("X-Share-Dialog") === "1") return showShareSettings(req, res);
	return res.redirect(303, action(req));
}

export async function showSharedItem(req, res) {
	if (req.share.file) {
		req.ownedFile = req.share.file;
		return showSharedFile(req, res);
	}
	return res.render("shares/folder", {
		title: req.share.folder.name, folder: req.share.folder,
		files: await listUserFiles(req.share.ownerId, req.share.folderId),
		shareBase: `/s/${req.share.token}`, expiresAt: req.share.expiresAt,
	});
}

export function showSharedFile(req, res) {
	const shareBase = `/s/${req.share.token}`;
	return res.render("shares/file", {
		title: req.ownedFile.originalName, file: req.ownedFile,
		fileBase: req.share.folderId ? `${shareBase}/files/${req.ownedFile.id}` : shareBase,
		backUrl: req.share.folderId ? shareBase : null,
		expiresAt: req.share.expiresAt, previewTypes: PREVIEW_TYPES, maxPreviewSize: MAX_FILE_SIZE,
	});
}
