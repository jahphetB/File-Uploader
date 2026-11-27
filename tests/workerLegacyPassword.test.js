import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import test from "node:test";
import { hashPassword } from "../src/services/passwordService.js";

test("Worker WebAssembly verifier preserves existing native Argon2id credentials", {
	skip: !existsSync(new URL("../workers/application/generated/argon2Module.js", import.meta.url)),
}, async () => {
	const { createLegacyVerifier } = await import("../workers/application/legacyPassword.js");
	const module = await WebAssembly.compile(await readFile(new URL("../node_modules/argon2-browser/dist/argon2.wasm", import.meta.url)));
	const verify = createLegacyVerifier(module);
	const password = "Legacy secret with Unicode Ω";
	const hash = await hashPassword(password);
	assert.equal(await verify(hash, password), true);
	assert.equal(await verify(hash, "wrong password"), false);
	await assert.rejects(() => verify(hash.replace("m=19456", "m=9999999"), password), /Unsupported/);
});
