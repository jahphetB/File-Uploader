import { env } from "cloudflare:workers";
import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import { prisma } from "../compatibility/database.js";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "../../src/config/fileTypes.js";
import { findFilesByOwner, findFileByIdAndOwner } from "../../src/repositories/fileRepository.js";
export const listUserFiles = (ownerId, folderId) => findFilesByOwner(ownerId, folderId);
export const getUserFile = (target) => findFileByIdAndOwner(target);

export async function getFilePreview(file) {
	if (ALLOWED_FILE_TYPES.get(extname(file.originalName).toLowerCase()) !== file.mimeType) throw Object.assign(new Error("Preview unavailable."), { status: 415 });
	if (file.size > MAX_FILE_SIZE) throw Object.assign(new Error("File is too large."), { status: 413 });
	const object = await env.FILES.get(file.storageKey);
	if (!object) throw Object.assign(new Error("File not found."), { status: 404 });
	if (object.size > MAX_FILE_SIZE) throw Object.assign(new Error("File is too large."), { status: 413 });
	return Buffer.from(await object.arrayBuffer());
}

export async function saveUploadedFile(ownerId, file, folderId = null) {
	const id = randomUUID();
	const key = `${ownerId}/${id}`;
	const now = Date.now();
	const reserved = await env.DB.prepare(`INSERT INTO UploadReservation (id, ownerId, bytes, storageKey, createdAt)
		SELECT ?, ?, ?, ?, ? WHERE
		(SELECT COALESCE(SUM(size),0) FROM File) + (SELECT COALESCE(SUM(bytes),0) FROM UploadReservation) + ? <= 500000000
		AND (SELECT COALESCE(SUM(size),0) FROM File WHERE ownerId = ?) + (SELECT COALESCE(SUM(bytes),0) FROM UploadReservation WHERE ownerId = ?) + ? <= 100000000`)
		.bind(id, ownerId, file.size, key, now, file.size, ownerId, ownerId, file.size).run();
	if (reserved.meta.changes !== 1) throw Object.assign(new Error("Storage allowance reached. Each account can store up to 100 MB."), { status: 413 });
	let metadataAttempted = false;
	let retainReservation = false;
	try {
		await env.FILES.put(key, file.buffer, { httpMetadata: { contentType: file.mimetype } });
		metadataAttempted = true;
		await env.DB.batch([
			env.DB.prepare('INSERT INTO File (id, originalName, storageKey, storageProvider, storageBucket, storageUrl, mimeType, size, createdAt, ownerId, folderId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
				.bind(id, file.originalname, key, "R2", "cloud-storage", `r2://cloud-storage/${key}`, file.mimetype, file.size, now, ownerId, folderId),
			env.DB.prepare('DELETE FROM UploadReservation WHERE id = ?').bind(id),
		]);
		return { id };
	} catch (error) {
		if (metadataAttempted) {
			try {
				const saved = await prisma.file.findUnique({ where: { storageKey: key } });
				if (saved) return saved;
			} catch {
				retainReservation = true;
				console.error("Upload reconciliation pending", { id });
				throw error;
			}
		}
		try { await env.FILES.delete(key); }
		catch { retainReservation = true; console.error("Upload cleanup pending", { id }); }
		if (folderId && !await prisma.folder.findFirst({ where: { id: folderId, ownerId }, select: { id: true } })) {
			throw Object.assign(new Error("Folder not found."), { code: "P2025" });
		}
		throw error;
	} finally {
		if (!retainReservation) await env.DB.prepare('DELETE FROM UploadReservation WHERE id = ?').bind(id).run();
	}
}
