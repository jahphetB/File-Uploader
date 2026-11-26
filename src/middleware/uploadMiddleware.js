import multer from "multer";
import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import { uploadDirectory } from "../config/storage.js";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "../config/fileTypes.js";
export { MAX_FILE_SIZE, ACCEPTED_EXTENSIONS } from "../config/fileTypes.js";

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
		const expectedType = ALLOWED_FILE_TYPES.get(extension);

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
