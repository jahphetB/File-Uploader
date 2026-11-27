import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, verifyPassword } from "../workers/compatibility/passwordService.js";

test("Worker password candidate uses distinct salts and verifies only the correct password", async () => {
	const password = "A representative password";
	const first = await hashPassword(password);
	const second = await hashPassword(password);
	assert.match(first, /^pbkdf2-sha256\$600000\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
	assert.notEqual(first, second);
	assert.equal(await verifyPassword(first, password), true);
	assert.equal(await verifyPassword(first, "wrong password"), false);
	assert.equal(await verifyPassword("$argon2id$existing-hash", password), false);
	assert.equal(await verifyPassword(first.replace("600000", "1"), password), false);
	assert.equal(await verifyPassword(first + "$extra", password), false);
});
