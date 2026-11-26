import {
	createFolder,
	findFoldersByOwner,
	findFolderByIdAndOwner,
	renameFolderByIdAndOwner,
	deleteFolderByIdAndOwner,
} from "../repositories/folderRepository.js";

export function addUserFolder({ ownerId, name }) {
	return createFolder({ ownerId, name });
}

export function listUserFolders(ownerId) {
	return findFoldersByOwner(ownerId);
}

export function getUserFolder({ ownerId, folderId }) {
	return findFolderByIdAndOwner({ ownerId, folderId });
}

export function renameUserFolder({ ownerId, folderId, name }) {
	return renameFolderByIdAndOwner({ ownerId, folderId, name });
}

export function deleteUserFolder({ ownerId, folderId }) {
	return deleteFolderByIdAndOwner({ ownerId, folderId });
}
