import { matchedData, validationResult } from "express-validator";
import {
	addUserFolder,
	listUserFolders,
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
