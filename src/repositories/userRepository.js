import { prisma } from "../db/prisma.js";

export async function createUser({ email, passwordHash }) {
	try {
		return await prisma.user.create({
			data: {
				email,
				passwordHash,
			},
			select: {
				id: true,
				email: true,
			},
		});
	} catch (error) {
		if (error.code === "P2002") {
			return null;
		}

		throw error;
	}
}

export function findUserByEmail(email) {
	return prisma.user.findUnique({
		where: { email },
		select: {
			id: true,
			email: true,
			passwordHash: true,
		},
	});
}

export function findUserById(id) {
	return prisma.user.findUnique({
		where: { id },
		select: {
			id: true,
			email: true,
		},
	});
}