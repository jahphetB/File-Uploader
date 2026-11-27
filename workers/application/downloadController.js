import { env } from "cloudflare:workers";
import { Readable } from "node:stream";

export async function downloadFile(req, res) {
	const file = req.ownedFile;
	const object = await env.FILES.get(file.storageKey);
	if (!object) return res.status(404).type("text").send("File not found.");
	res.attachment(file.originalName);
	res.set({ "Content-Type": "application/octet-stream", "Content-Length": String(object.size), "X-Content-Type-Options": "nosniff" });
	Readable.fromWeb(object.body).on("error", (error) => res.destroy(error)).pipe(res);
}
