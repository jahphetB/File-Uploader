import { prisma } from "../db/prisma.js";

export function createFolder({ ownerId, name }) {
	return prisma.folder.create({
		data: { ownerId, name },
		select: {
			id: true,
			name: true,
		},
	});
}

export function findFoldersByOwner(ownerId) {
	return prisma.folder.findMany({
		where: { ownerId },
		orderBy: [
			{ name: "asc" },
			{ id: "asc" },
		],
		select: {
			id: true,
			name: true,
		},
	});
}

export function findFolderByIdAndOwner({ folderId, ownerId }) {
	return prisma.folder.findFirst({
		where: {
			id: folderId,
			ownerId,
		},
		select: {
			id: true,
			name: true,
		},
	});
}

export async function renameFolderByIdAndOwner({ folderId, ownerId, name }) {
	const result = await prisma.folder.updateMany({
		where: { id: folderId, ownerId },
		data: { name },
	});
	return result.count === 1;
}

export function deleteFolderByIdAndOwner({ folderId, ownerId }) {
	return prisma.$transaction(async (transaction) => {
		// Block new file references until detaching files and deleting the folder commit.
		const folders = await transaction.$queryRaw`
			SELECT "id" FROM "Folder"
			WHERE "id" = ${folderId}::uuid AND "ownerId" = ${ownerId}::uuid
			FOR UPDATE
		`;
		if (folders.length === 0) {
			return false;
		}

		await transaction.file.updateMany({
			where: { folderId, ownerId },
			data: { folderId: null },
		});
		await transaction.folder.delete({ where: { id: folderId, ownerId } });
		return true;
	});
}
