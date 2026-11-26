import { readFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { extname, join } from "node:path";
import { storageProvider, getSupabaseSettings, uploadDirectory } from "../config/storage.js";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "../config/fileTypes.js";
import { uploadCloudFile, removeCloudFile, downloadCloudFile } from "./cloudStorageService.js";
import {
	createFile,
	findFilesByOwner,
	findFileByIdAndOwner,
	findFileByStorageKey,
} from "../repositories/fileRepository.js";

export function listUserFiles(ownerId, folderId) {
	return findFilesByOwner(ownerId, folderId);
}

export function getUserFile({ fileId, ownerId }) {
	return findFileByIdAndOwner({ fileId, ownerId });
}

export async function getFilePreview(file) {
	if (ALLOWED_FILE_TYPES.get(extname(file.originalName).toLowerCase()) !== file.mimeType) {
		throw Object.assign(new Error("Preview is unavailable for this file type."), { status: 415 });
	}
	if (file.size > MAX_FILE_SIZE) {
		throw Object.assign(new Error("This file is too large to preview."), { status: 413 });
	}
	let contents;
	if (file.storageProvider === "SUPABASE") {
		contents = await downloadCloudFile({ bucket: file.storageBucket, key: file.storageKey, allowMissing: true });
		if (contents === null) throw Object.assign(new Error("File not found."), { status: 404 });
	} else {
		// Local uploads have UUID keys. Never resolve a stored path outside uploads.
		if (!/^[0-9a-f-]{36}$/i.test(file.storageKey)) {
			throw Object.assign(new Error("File not found."), { status: 404 });
		}
		try {
			contents = await readFile(join(uploadDirectory, file.storageKey));
		} catch (error) {
			if (error.code === "ENOENT") throw Object.assign(new Error("File not found."), { status: 404 });
			throw error;
		}
	}
	if (contents.length > MAX_FILE_SIZE) {
		throw Object.assign(new Error("This file is too large to preview."), { status: 413 });
	}
	return contents;
}

export async function saveUploadedFile(ownerId, file, folderId = null) {
	if (storageProvider === "supabase") {
		return saveCloudUpload(ownerId, file, folderId);
	}
	try {
		return await createFile({
			ownerId,
			folderId,
			originalName: file.originalname,
			storageKey: file.filename,
			mimeType: file.mimetype,
			size: file.size,
		});
	} catch (error) {
		try {
			await rm(file.path, { force: true });
		} catch (cleanupError) {
			console.error("Upload cleanup failed:", cleanupError);
		}

		throw error;
	}
}

async function saveCloudUpload(ownerId, file, folderId) {
	const { url, bucket } = getSupabaseSettings();
	const key = `${ownerId}/${randomUUID()}`;
	let metadataAttempted = false;
	try {
		const contents = await readFile(file.path);
		await uploadCloudFile({ bucket, key, contents, mimeType: file.mimetype });
		metadataAttempted = true;
		return await createFile({
			ownerId, folderId,
			originalName: file.originalname,
			storageKey: key,
			storageProvider: "SUPABASE",
			storageBucket: bucket,
			storageUrl: `${url}/storage/v1/object/authenticated/${bucket}/${key}`,
			mimeType: file.mimetype,
			size: file.size,
		});
	} catch (error) {
		if (metadataAttempted) {
			try {
				// Reconcile a possible committed insert before removing its object.
				const saved = await findFileByStorageKey(key);
				if (saved) return saved;
			} catch {
				console.error("Cloud upload needs reconciliation:", { bucket, key });
				throw error;
			}
		}
		try {
			// A timed-out upload can have reached Storage even when its response was lost.
			await removeCloudFile({ bucket, key });
		} catch {
			console.error("Cloud upload cleanup needs retry:", { bucket, key });
		}
		throw error;
	} finally {
		try {
			await rm(file.path, { force: true });
		} catch {
			console.error("Temporary upload cleanup needs retry:", { filename: file.filename });
		}
	}
}
