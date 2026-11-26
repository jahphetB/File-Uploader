import { fileURLToPath } from "node:url";

export const uploadDirectory = fileURLToPath(new URL("../../uploads/", import.meta.url));

export const storageProvider = process.env.STORAGE_PROVIDER ?? "local";
if (!["local", "supabase"].includes(storageProvider)) {
	throw new Error("STORAGE_PROVIDER must be local or supabase.");
}

export function getSupabaseSettings() {
	const url = process.env.SUPABASE_URL;
	const key = process.env.SUPABASE_SECRET_KEY;
	const bucket = process.env.SUPABASE_STORAGE_BUCKET;
	if (!url || !key || !bucket) {
		throw new Error("SUPABASE_URL, SUPABASE_SECRET_KEY and SUPABASE_STORAGE_BUCKET are required for cloud storage.");
	}
	const parsed = new URL(url);
	if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
		throw new Error("SUPABASE_URL must be the HTTPS project origin.");
	}
	if (!/^[a-zA-Z0-9_-]+$/.test(bucket)) {
		throw new Error("SUPABASE_STORAGE_BUCKET must contain letters, numbers, hyphens or underscores.");
	}
	return { url: parsed.origin, key, bucket };
}

if (storageProvider === "supabase") {
	getSupabaseSettings();
}
