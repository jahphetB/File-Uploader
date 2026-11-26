import { prisma } from "../src/db/prisma.js";
import { findLocalFiles, findMigratedFiles } from "../src/repositories/fileRepository.js";
import { inventoryLocalFile, migrateLocalFile, verifyMigratedFile } from "../src/services/storageMigrationService.js";

const args = process.argv.slice(2);
let fileId;
try {
	if (args.length > 1 || (args.length === 1 && !["--apply", "--verify"].includes(args[0]))) {
		throw Object.assign(new Error(), { code: "USE_NO_FLAG_OR_APPLY_OR_VERIFY" });
	}
	if (args[0] === "--verify") {
		const files = await findMigratedFiles();
		for (const file of files) {
			fileId = file.id;
			await verifyMigratedFile(file);
		}
		console.log("Migrated objects match retained local originals.", { verifiedFiles: files.length });
	} else {
		const files = await findLocalFiles();
		let bytes = 0;
		// Check all local sources before changing the first database location.
		for (const file of files) {
			fileId = file.id;
			bytes += await inventoryLocalFile(file);
		}
		console.log("Local inventory verified.", { localFiles: files.length, totalBytes: bytes });
		if (args[0] === "--apply") {
			for (const file of files) {
				fileId = file.id;
				const result = await migrateLocalFile(file);
				console.log("File transition verified.", { fileId, result });
			}
			console.log("Storage transition finished. Local originals retained.");
		} else {
			console.log("Use --apply to copy files, or --verify to compare migrated copies.");
		}
	}
} catch (error) {
	console.error("Storage transition stopped. Rerun after resolving the failure.", {
		fileId, code: error.code ?? error.name,
	});
	process.exitCode = 1;
} finally {
	await prisma.$disconnect();
}
