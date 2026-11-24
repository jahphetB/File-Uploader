import assert from "node:assert/strict";
import test from "node:test";
import {
	hashPassword,
	verifyPassword,
} from "../src/services/passwordService.js";

test("uses fresh salts and verifies passwords correctly", async () => {
	const password = "This is a test-only passphrase.";

	const firstHash = await hashPassword(password);
	const secondHash = await hashPassword(password);

	assert.notEqual(firstHash, secondHash);

	assert.equal(await verifyPassword(firstHash, password), true);
	assert.equal(await verifyPassword(secondHash, password), true);
	assert.equal(await verifyPassword(firstHash, "Wrong password"), false);
});