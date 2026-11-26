import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getSupabaseSettings, uploadDirectory } from "../config/storage.js";
import { downloadCloudFile, uploadCloudFile } from "./cloudStorageService.js";
import { findFileByIdAndOwner, switchFileToCloud } from "../repositories/fileRepository.js";

function migrationError(code, fileId) {
	const error = new Error("Storage migration verification failed.");
	error.code = code;
	error.fileId = fileId;
	return error;
}

async function localContents(file, key) {
	if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
		throw migrationError("INVALID_LOCAL_STORAGE_KEY", file.id);
	}
	const contents = await readFile(join(uploadDirectory, key));
	if (contents.length !== file.size) throw migrationError("LOCAL_SIZE_MISMATCH", file.id);
	return contents;
}

export async function inventoryLocalFile(file) {
	const contents = await localContents(file, file.storageKey);
	return contents.length;
}

export async function migrateLocalFile(file) {
	if (file.storageProvider !== "LOCAL") throw migrationError("MIGRATION_CONFLICT", file.id);
	const contents = await localContents(file, file.storageKey);
	const { url, bucket } = getSupabaseSettings();
	// A stable destination lets interrupted or concurrent runs reuse the same copy.
	const key = `${file.ownerId}/migrated/${file.storageKey}`;
	let remote = await downloadCloudFile({ bucket, key, allowMissing: true });
	if (remote === null) {
		try {
			await uploadCloudFile({ bucket, key, contents, mimeType: file.mimeType });
		} catch (error) {
			// A response may be lost after an upload commits, or another run may win.
			remote = await downloadCloudFile({ bucket, key, allowMissing: true });
			if (remote === null) throw error;
		}
		if (remote === null) remote = await downloadCloudFile({ bucket, key });
	}
	if (!contents.equals(remote)) throw migrationError("CLOUD_CONTENT_MISMATCH", file.id);

	const location = {
		storageProvider: "SUPABASE",
		storageKey: key,
		storageBucket: bucket,
		storageUrl: `${url}/storage/v1/object/authenticated/${bucket}/${key}`,
	};
	try {
		if (await switchFileToCloud(file, location)) return "migrated";
	} catch (error) {
		const current = await findFileByIdAndOwner({ fileId: file.id, ownerId: file.ownerId });
		if (matchesLocation(current, location)) return "already migrated";
		throw error;
	}
	const current = await findFileByIdAndOwner({ fileId: file.id, ownerId: file.ownerId });
	if (!matchesLocation(current, location)) throw migrationError("MIGRATION_CONFLICT", file.id);
	return "already migrated";
}

function matchesLocation(file, location) {
	return file?.storageProvider === location.storageProvider
		&& file.storageBucket === location.storageBucket
		&& file.storageKey === location.storageKey
		&& file.storageUrl === location.storageUrl;
}

export async function verifyMigratedFile(file) {
	const [ownerId, directory, key, extra] = file.storageKey.split("/");
	if (file.storageProvider !== "SUPABASE" || ownerId !== file.ownerId || directory !== "migrated" || extra !== undefined) {
		throw migrationError("INVALID_MIGRATED_STORAGE_KEY", file.id);
	}
	const contents = await localContents(file, key);
	const remote = await downloadCloudFile({ bucket: file.storageBucket, key: file.storageKey });
	if (!contents.equals(remote)) throw migrationError("CLOUD_CONTENT_MISMATCH", file.id);
}
