import { storageProvider, getSupabaseSettings } from "./storage.js";

export function getRuntimeSettings() {
	const hops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
	if (!Number.isInteger(hops) || hops < 0) {
		throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
	}
	if (process.env.NODE_ENV === "production") {
		const origin = new URL(process.env.APP_ORIGIN);
		if (origin.protocol !== "https:") throw new Error("Production APP_ORIGIN requires HTTPS.");
		if (storageProvider !== "supabase") throw new Error("Production uploads require Supabase Storage.");
		getSupabaseSettings();
	}
	return { trustProxyHops: hops };
}
