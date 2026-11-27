import { createArgon2Module } from "./generated/argon2Module.js";

export function createLegacyVerifier(wasmModule) {
	let loaded;
	return async (encoded, password) => {
		if (!/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.test(encoded)) {
			throw new Error("Unsupported legacy password parameters; account migration needs review.");
		}
		loaded ??= createArgon2Module(wasmModule);
		const module = await loaded;
		const passwordBytes = new TextEncoder().encode(password);
		const encodedBytes = new TextEncoder().encode(encoded + "\0");
		const pass = module._malloc(passwordBytes.length + 1);
		const hash = module._malloc(encodedBytes.length);
		try {
			module.HEAPU8.set(passwordBytes, pass);
			module.HEAPU8.set(encodedBytes, hash);
			return module._argon2_verify_ext(hash, pass, passwordBytes.length, 0, 0, 0, 0, 2) === 0;
		} finally {
			module.HEAPU8.fill(0, pass, pass + passwordBytes.length + 1);
			module._free(pass);
			module._free(hash);
		}
	};
}
