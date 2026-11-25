import multer from "multer";
import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_FILE_SIZE = 10_000_000;

const allowedTypes = new Map([
	[".pdf", "application/pdf"],
	[".jpg", "image/jpeg"],
	[".jpeg", "image/jpeg"],
	[".png", "image/png"],
	[".txt", "text/plain"],
]);

export const ACCEPTED_EXTENSIONS = [...allowedTypes.keys()].join(",");

const uploadDirectory = fileURLToPath(
	new URL("../../uploads/", import.meta.url),
);

export const upload = multer({
	storage: multer.diskStorage({
		destination: uploadDirectory,

		filename(req, file, callback) {
			callback(null, randomUUID());
		},
	}),

	limits: {
		fileSize: MAX_FILE_SIZE,
		files: 1,
		fields: 0,
		parts: 2,
	},

	fileFilter(req, file, callback) {
		const extension = extname(file.originalname).toLowerCase();
		const expectedType = allowedTypes.get(extension);

		if (!expectedType || expectedType !== file.mimetype) {
			const error = new Error(
				"Choose a PDF, JPEG, PNG, or TXT file.",
			);

			error.code = "INVALID_FILE_TYPE";
			return callback(error);
		}

		return callback(null, true);
	},
});