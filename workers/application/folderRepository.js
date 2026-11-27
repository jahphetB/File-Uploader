import { env } from "cloudflare:workers";
export { createFolder, findFoldersByOwner, findFolderByIdAndOwner, renameFolderByIdAndOwner } from "../../src/repositories/folderRepository.js";

export async function deleteFolderByIdAndOwner({ folderId, ownerId }) {
	const result = await env.DB.batch([
		env.DB.prepare('UPDATE "File" SET "folderId" = NULL WHERE "folderId" = ? AND "ownerId" = ? AND EXISTS (SELECT 1 FROM "Folder" WHERE id = ? AND "ownerId" = ?)').bind(folderId, ownerId, folderId, ownerId),
		env.DB.prepare('DELETE FROM "Folder" WHERE id = ? AND "ownerId" = ?').bind(folderId, ownerId),
	]);
	// D1 also counts cascaded share-link deletions in this statement's changes.
	return result[1].meta.changes > 0;
}
