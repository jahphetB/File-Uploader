import { body, param } from "express-validator";

export const folderNameValidators = [
	body("name")
		.isString()
		.withMessage("Enter a folder name.")
		.bail()
		.trim()
		.isLength({ min: 1, max: 80 })
		.withMessage("Folder names must contain 1–80 characters.")
		.bail()
		.matches(/^[^\u0000-\u001F\u007F]+$/u)
		.withMessage("Folder names cannot contain control characters."),
];

export const folderIdValidators = [
	param("folderId")
		.isUUID()
		.withMessage("Folder not found."),
];