import {
	createUser,
	findUserByEmail,
} from "../repositories/userRepository.js";
import {
	hashPassword,
	verifyPassword,
} from "./passwordService.js";

export async function registerUser({ email, password }) {
	const passwordHash = await hashPassword(password);

	return createUser({
		email,
		passwordHash,
	});
}

export async function authenticateUser({ email, password }) {
	if (typeof email !== "string" || typeof password !== "string") {
		return null;
	}

	const user = await findUserByEmail(email.trim().toLowerCase());

	if (!user) {
		await hashPassword(password);
		return null;
	}

	const passwordMatches = await verifyPassword(user.passwordHash, password);

	if (!passwordMatches) {
		return null;
	}

	return {
		id: user.id,
		email: user.email,
	};
}