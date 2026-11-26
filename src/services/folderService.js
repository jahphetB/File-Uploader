import {
	createFolder,
	findFoldersByOwner,
	findFolderByIdAndOwner,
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