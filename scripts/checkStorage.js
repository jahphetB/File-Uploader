import { checkCloudStorage } from "../src/services/cloudStorageService.js";

try {
	await checkCloudStorage();
	console.log("Supabase Storage connected. Bucket is private.");
} catch (error) {
	console.error("Storage check failed:", error.message);
	if (error.storageStatus) console.error("Storage HTTP status:", error.storageStatus);
	process.exitCode = 1;
}
