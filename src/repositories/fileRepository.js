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
			mimeType: true,
			storageKey: true,
			storageProvider: true,
			storageBucket: true,
			storageUrl: true,
			folder: { select: { id: true, name: true } },
		},
	});
}

export function findFileByStorageKey(storageKey) {
	return prisma.file.findUnique({ where: { storageKey } });
}

export function findLocalFiles() {
	return prisma.file.findMany({ where: { storageProvider: "LOCAL" }, orderBy: { id: "asc" } });
}

export function findMigratedFiles() {
	return prisma.file.findMany({
		where: { storageProvider: "SUPABASE", storageKey: { contains: "/migrated/" } },
		orderBy: { id: "asc" },
	});
}

export async function switchFileToCloud(file, location) {
	const result = await prisma.file.updateMany({
		where: {
			id: file.id,
			ownerId: file.ownerId,
			storageProvider: "LOCAL",
			storageKey: file.storageKey,
			size: file.size,
			mimeType: file.mimeType,
		},
		data: location,
	});
	return result.count === 1;
}
