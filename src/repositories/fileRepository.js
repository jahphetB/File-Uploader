import { prisma } from "../db/prisma.js";

export function createFile({
	ownerId,
	originalName,
	storageKey,
	mimeType,
	size,
	folderId = null,
	storageProvider = "LOCAL",
	storageBucket = null,
	storageUrl = null,
}) {
	return prisma.file.create({
		data: {
			owner: { connect: { id: ownerId } },
			...(folderId ? { folder: { connect: { id: folderId, ownerId } } } : {}),
			originalName,
			storageKey,
			storageProvider,
			storageBucket,
			storageUrl,
			mimeType,
			size,
		},
	});
}

export function findFilesByOwner(ownerId, folderId) {
	return prisma.file.findMany({
		where: { ownerId, folderId },
		orderBy: [
			{ createdAt: "desc" },
			{ id: "desc" },
		],
		select: {
			id: true,
			originalName: true,
			size: true,
			folder: { select: { id: true, name: true } },
		},
	});
}

export function findFileByIdAndOwner({ fileId, ownerId }) {
	return prisma.file.findFirst({
		where: { id: fileId, ownerId },
		select: {
			id: true,
			originalName: true,
			size: true,
			createdAt: true,
			storageKey: true,
			storageProvider: true,
			storageBucket: true,
			folder: { select: { id: true, name: true } },
		},
	});
}

export function findFileByStorageKey(storageKey) {
	return prisma.file.findUnique({ where: { storageKey } });
}
