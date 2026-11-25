import { rm } from "node:fs/promises";
import {
	createFile,
	findFilesByOwner,
} from "../repositories/fileRepository.js";

export function listUserFiles(ownerId) {
	return findFilesByOwner(ownerId);
}

export async function saveUploadedFile(ownerId, file) {
	try {
		return await createFile({
			ownerId,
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