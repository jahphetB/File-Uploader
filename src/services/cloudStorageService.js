import { createClient } from "@supabase/supabase-js";
import { getSupabaseSettings } from "../config/storage.js";

export const DOWNLOAD_URL_LIFETIME_SECONDS = 60;

function storageClient() {
	const { url, key } = getSupabaseSettings();
	return createClient(url, key, {
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
		global: { fetch: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(30_000) }) },
	}).storage;
}

function storageError(operation, error) {
	// Keep API response bodies, credentials and signed URLs out of application logs.
	const failure = new Error(`Cloud storage ${operation} failed.`);
	const status = Number(error?.statusCode ?? error?.status);
	failure.code = "CLOUD_STORAGE_ERROR";
	if (Number.isInteger(status) && status >= 100 && status <= 599) {
		failure.storageStatus = status;
	}
	return failure;
}

async function privateBucket(bucket) {
	const storage = storageClient();
	const { data, error } = await storage.getBucket(bucket);
	if (error) throw storageError("bucket check", error);
	if (!data || data.public !== false) {
		throw new Error("Cloud storage requires a private bucket.");
	}
	return storage.from(bucket);
}

export async function checkCloudStorage() {
	const { bucket } = getSupabaseSettings();
	await privateBucket(bucket);
}

export async function uploadCloudFile({ bucket, key, contents, mimeType }) {
	const target = await privateBucket(bucket);
	const { error } = await target.upload(key, contents, {
		contentType: mimeType,
		cacheControl: "0",
		upsert: false,
	});
	if (error) throw storageError("upload", error);
}

export async function removeCloudFile({ bucket, key }) {
	const { error } = await storageClient().from(bucket).remove([key]);
	if (error) throw storageError("cleanup", error);
}

export async function downloadCloudFile({ bucket, key, allowMissing = false }) {
	const target = await privateBucket(bucket);
	const { data, error } = await target.download(key, {}, { cache: "no-store" });
	if (error) {
		if (allowMissing && error.code === "NoSuchKey") return null;
		throw storageError("verification download", error);
	}
	return Buffer.from(await data.arrayBuffer());
}

export async function createCloudDownload(file) {
	const target = await privateBucket(file.storageBucket);
	const { data, error } = await target.createSignedUrl(file.storageKey, DOWNLOAD_URL_LIFETIME_SECONDS, {
		download: file.originalName,
	});
	if (error || !data?.signedUrl) throw storageError("download signing", error);
	return data.signedUrl;
}
