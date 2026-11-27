import argon2Wasm from "../../node_modules/argon2-browser/dist/argon2.wasm";
import { createLegacyVerifier } from "./legacyPassword.js";
import { hashPassword, verifyPassword as verifyScrypt } from "../compatibility/passwordService.js";
export { hashPassword };

const verifyLegacy = createLegacyVerifier(argon2Wasm);
export async function verifyPassword(encoded, password) {
	if (!encoded.startsWith("$argon2id$")) return verifyScrypt(encoded, password);
	return verifyLegacy(encoded, password);
}
