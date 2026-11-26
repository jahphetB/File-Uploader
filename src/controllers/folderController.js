import { matchedData, validationResult } from "express-validator";
import {
	addUserFolder,
	listUserFolders,
	renameUserFolder,
	deleteUserFolder,
} from "../services/folderService.js";

async function renderFolders(
	req,
	res,
	{ status = 200, name = "", error = null } = {},
) {
	const folders = await listUserFolders(req.user.id);

	return res.status(status).render("folders/index", {
		title: "My folders",
		folders,
		name,
		error,
	});
}

export function showFolders(req, res) {
	return renderFolders(req, res);
}

export async function submitCreateFolder(req, res) {
	const validation = validationResult(req);

	if (!validation.isEmpty()) {
		return renderFolders(req, res, {
			status: 400,
			name: typeof req.body?.name === "string" ? req.body.name : "",
			error: validation.array({ onlyFirstError: true })[0].msg,
		});
	}

	const { name } = matchedData(req);

	const folder = await addUserFolder({
		ownerId: req.user.id,
		name,
	});

	return res.redirect(303, `/folders/${folder.id}`);
}

export function showRenameFolder(req, res) {
	return res.render("folders/edit", {
		title: "Rename folder",
		folder: req.folder,
		name: req.folder.name,
		error: null,
	});
}

export async function submitRenameFolder(req, res) {
	const validation = validationResult(req);
	if (!validation.isEmpty()) {
		return res.status(400).render("folders/edit", {
			title: "Rename folder",
			folder: req.folder,
			name: typeof req.body?.name === "string" ? req.body.name : "",
			error: validation.array({ onlyFirstError: true })[0].msg,
		});
	}

	const { name } = matchedData(req, { locations: ["body"] });
	const renamed = await renameUserFolder({
		ownerId: req.user.id,
		folderId: req.folder.id,
		name,
	});
	if (!renamed) {
		return res.status(404).type("text").send("Folder not found.");
	}
	return res.redirect(303, `/folders/${req.folder.id}`);
}

export async function submitDeleteFolder(req, res) {
	const deleted = await deleteUserFolder({ ownerId: req.user.id, folderId: req.folder.id });
	if (!deleted) {
		return res.status(404).type("text").send("Folder not found.");
	}
	return res.redirect(303, "/folders");
}
