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