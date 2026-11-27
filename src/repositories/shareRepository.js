import { prisma } from "../db/prisma.js";

export function findOwnedShare({ ownerId, fileId, folderId }) {
	return prisma.shareLink.findFirst({ where: { ownerId, fileId, folderId } });
}

export function saveShare({ ownerId, fileId, folderId, token, expiresAt }) {
	return prisma.shareLink.upsert({
		where: { ...(fileId ? { fileId } : { folderId }), ownerId },
		create: {
			owner: { connect: { id: ownerId } },
			...(fileId ? { file: { connect: { id: fileId, ownerId } } } : { folder: { connect: { id: folderId, ownerId } } }),
			token, expiresAt,
		},
		update: { token, expiresAt, createdAt: new Date() },
	});
}

export function deleteOwnedShare({ ownerId, fileId, folderId }) {
	return prisma.shareLink.deleteMany({ where: { ownerId, fileId, folderId } });
}

export function findActiveShare(token, now) {
	return prisma.shareLink.findFirst({
		where: { token, expiresAt: { gt: now } },
		include: { file: true, folder: true },
	});
}

export function findSharedFolderFile({ fileId, folderId, ownerId }) {
	return prisma.file.findFirst({ where: { id: fileId, folderId, ownerId } });
}
