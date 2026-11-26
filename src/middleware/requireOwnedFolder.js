import { matchedData, validationResult } from "express-validator";
import { getUserFolder } from "../services/folderService.js";

export async function requireOwnedFolder(req, res, next) {
	if (!validationResult(req).isEmpty()) {
		return res.status(404).type("text").send("Folder not found.");
	}

	const { folderId } = matchedData(req, { locations: ["params"] });
	const folder = await getUserFolder({ ownerId: req.user.id, folderId });

	if (!folder) {
		return res.status(404).type("text").send("Folder not found.");
	}

	req.folder = folder;
	return next();
}
