import { matchedData, validationResult } from "express-validator";
import { getUserFile } from "../services/fileService.js";

export async function requireOwnedFile(req, res, next) {
	if (!validationResult(req).isEmpty()) {
		return res.status(404).type("text").send("File not found.");
	}

	const { fileId } = matchedData(req, { locations: ["params"] });
	const file = await getUserFile({ fileId, ownerId: req.user.id });
	if (!file) {
		return res.status(404).type("text").send("File not found.");
	}

	req.ownedFile = file;
	return next();
}
