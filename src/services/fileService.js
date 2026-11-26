import { rm } from "node:fs/promises";
import {
	createFile,
	findFilesByOwner,
} from "../repositories/fileRepository.js";

export function listUserFiles(ownerId, folderId) {
	return findFilesByOwner(ownerId, folderId);
}

export async function saveUploadedFile(ownerId, file, folderId = null) {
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
