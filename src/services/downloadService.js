import { uploadDirectory } from "../config/storage.js";
import { createCloudDownload } from "./cloudStorageService.js";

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
		headers: { "Content-Type": "application/octet-stream", "X-Content-Type-Options": "nosniff" },
	}, (error) => {
		if (!error) return;
		if (res.headersSent) return next(error);
		if (error.code === "ENOENT" || error.status === 404) return res.status(404).type("text").send("File not found.");
		return next(error);
	});
}
