import { readFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { storageProvider, getSupabaseSettings } from "../config/storage.js";
import { uploadCloudFile, removeCloudFile } from "./cloudStorageService.js";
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
