import multer from "multer";
import { uploadDirectory } from "../config/storage.js";
import { PREVIEW_TYPES } from "../config/fileTypes.js";
import { createCloudDownload } from "../services/cloudStorageService.js";
import {
	ACCEPTED_EXTENSIONS,
	MAX_FILE_SIZE,
} from "../middleware/uploadMiddleware.js";
import {
	listUserFiles,
	saveUploadedFile,
	getFilePreview,
} from "../services/fileService.js";

async function renderFiles(req, res, { status = 200, error = null } = {}) {
	const folder = req.folder ?? null;
	const files = await listUserFiles(req.user.id, folder?.id);

	return res.status(status).render(folder ? "folders/show" : "files/index", {
		title: folder?.name ?? "My files",
		folder,
		uploadAction: folder ? `/folders/${folder.id}/files` : "/files",
		files,
		error,
		acceptedExtensions: ACCEPTED_EXTENSIONS,
		maxFileSizeMb: MAX_FILE_SIZE / 1_000_000,
		previewTypes: PREVIEW_TYPES,
		maxPreviewSize: MAX_FILE_SIZE,
	});
}

export function showFiles(req, res) {
	return renderFiles(req, res);
}

export function showFile(req, res) {
	return res.render("files/show", {
		title: req.ownedFile.originalName,
		file: req.ownedFile,
		previewTypes: PREVIEW_TYPES,
		maxPreviewSize: MAX_FILE_SIZE,
	});
}

export async function previewFile(req, res, next) {
	try {
		const contents = await getFilePreview(req.ownedFile);
		res.set({
			"Content-Type": "application/octet-stream",
			"Content-Disposition": "attachment",
			"X-Content-Type-Options": "nosniff",
			"Content-Security-Policy": "sandbox; default-src 'none'",
			"Cross-Origin-Resource-Policy": "same-origin",
		});
		return res.send(contents);
	} catch (error) {
		if ([404, 413, 415].includes(error.status)) {
			return res.status(error.status).type("text").send(error.message);
		}
		return next(error);
	}
}

export async function downloadFile(req, res, next) {
	const file = req.ownedFile;
	if (file.storageProvider === "SUPABASE") {
		const url = await createCloudDownload(file);
		res.set("Referrer-Policy", "no-referrer");
		return res.redirect(303, url);
	}
	return res.download(file.storageKey, file.originalName, {
		root: uploadDirectory,
		dotfiles: "deny",
		cacheControl: false,
		headers: {
			"Content-Type": "application/octet-stream",
			"X-Content-Type-Options": "nosniff",
		},
	}, (error) => {
		if (!error) {
			return;
		}
		if (res.headersSent) {
			return next(error);
		}
		if (error.code === "ENOENT" || error.status === 404) {
			return res.status(404).type("text").send("File not found.");
		}
		return next(error);
	});
}

export async function submitUpload(req, res) {
	if (!req.file) {
		return renderFiles(req, res, {
			status: 400,
			error: "Choose a file to upload.",
		});
	}

	try {
		await saveUploadedFile(req.user.id, req.file, req.folder?.id);
	} catch (error) {
		// The folder may have been deleted after the check before Multer.
		if (req.folder && error.code === "P2025") {
			return res.status(404).type("text").send("Folder not found.");
		}
		throw error;
	}

	return res.redirect(303, req.folder ? `/folders/${req.folder.id}` : "/files");
}

export function handleUploadError(error, req, res, next) {
	if (error.code === "INVALID_FILE_TYPE") {
		return renderFiles(req, res, {
			status: 400,
			error: error.message,
		});
	}

	if (error instanceof multer.MulterError) {
		const tooLarge = error.code === "LIMIT_FILE_SIZE";

		return renderFiles(req, res, {
			status: tooLarge ? 413 : 400,
			error: tooLarge
				? `Files must be ${MAX_FILE_SIZE / 1_000_000} MB or smaller.`
				: "Choose one file and try again.",
		});
	}

	return next(error);
}
