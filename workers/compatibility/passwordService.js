import { pbkdf2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(pbkdf2);
const iterations = 600_000;

// This candidate must pass deployed CPU measurements before production adoption.
export async function hashPassword(password) {
	const salt = randomBytes(16);
	const hash = await derive(password, salt, iterations, 32, "sha256");
	return `pbkdf2-sha256$${iterations}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(encoded, password) {
	const [scheme, count, salt, expected, extra] = encoded.split("$");
	if (scheme !== "pbkdf2-sha256" || Number(count) !== iterations || extra !== undefined
		|| !/^[a-f0-9]{32}$/.test(salt ?? "") || !/^[a-f0-9]{64}$/.test(expected ?? "")) return false;
	const actual = await derive(password, Buffer.from(salt, "hex"), iterations, 32, "sha256");
	return timingSafeEqual(actual, Buffer.from(expected, "hex"));
}
