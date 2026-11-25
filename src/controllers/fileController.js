import multer from "multer";
import {
	ACCEPTED_EXTENSIONS,
	MAX_FILE_SIZE,
} from "../middleware/uploadMiddleware.js";
import {
	listUserFiles,
	saveUploadedFile,
} from "../services/fileService.js";

async function renderFiles(req, res, { status = 200, error = null } = {}) {
	const files = await listUserFiles(req.user.id);

	return res.status(status).render("files/index", {
		title: "My files",
		files,
		error,
		acceptedExtensions: ACCEPTED_EXTENSIONS,
		maxFileSizeMb: MAX_FILE_SIZE / 1_000_000,
	});
}

export function showFiles(req, res) {
	return renderFiles(req, res);
}

export async function submitUpload(req, res) {
	if (!req.file) {
		return renderFiles(req, res, {
			status: 400,
			error: "Choose a file to upload.",
		});
	}

	await saveUploadedFile(req.user.id, req.file);

	return res.redirect(303, "/files");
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