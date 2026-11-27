import multer from "multer";
import { extname } from "node:path";
import { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } from "../../src/config/fileTypes.js";
export { MAX_FILE_SIZE, ACCEPTED_EXTENSIONS } from "../../src/config/fileTypes.js";

export const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 0, parts: 2 },
	fileFilter(req, file, callback) {
		if (ALLOWED_FILE_TYPES.get(extname(file.originalname).toLowerCase()) !== file.mimetype) {
			return callback(Object.assign(new Error("Choose a PDF, JPEG, PNG, or TXT file."), { code: "INVALID_FILE_TYPE" }));
		}
		callback(null, true);
	},
});
