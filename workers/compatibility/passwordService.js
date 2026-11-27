import { scrypt, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
const options = { N: 16_384, r: 8, p: 5, maxmem: 32 * 1024 * 1024 };

// This candidate must pass deployed CPU measurements before production adoption.
export async function hashPassword(password) {
	const salt = randomBytes(16);
	const hash = await derive(password, salt, 32, options);
	return `scrypt$${options.N}$${options.r}$${options.p}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export async function verifyPassword(encoded, password) {
	const [scheme, cost, blockSize, parallelism, salt, expected, extra] = encoded.split("$");
	if (scheme !== "scrypt" || cost !== "16384" || blockSize !== "8" || parallelism !== "5" || extra !== undefined
		|| !/^[a-f0-9]{32}$/.test(salt ?? "") || !/^[a-f0-9]{64}$/.test(expected ?? "")) return false;
	const actual = await derive(password, Buffer.from(salt, "hex"), 32, options);
	return timingSafeEqual(actual, Buffer.from(expected, "hex"));
}
