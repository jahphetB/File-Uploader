import { prisma } from "../db/prisma.js";

export function createFile({
	ownerId,
	originalName,
	storageKey,
	mimeType,
	size,
}) {
	return prisma.file.create({
		data: {
			ownerId,
			originalName,
			storageKey,
			mimeType,
			size,
		},
	});
}

export function findFilesByOwner(ownerId) {
	return prisma.file.findMany({
		where: { ownerId },
		orderBy: [
			{ createdAt: "desc" },
			{ id: "desc" },
		],
		select: {
			id: true,
			originalName: true,
			size: true,
		},
	});
}