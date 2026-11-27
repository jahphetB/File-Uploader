import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { hashPassword } from "../src/services/passwordService.js";

const base = new URL(process.argv[2] ?? "http://localhost:8787").origin;
const origin = "https://cloud-storage.jahphet.workers.dev";
const remote = base.startsWith("https:");
const password = randomUUID();
const email = `verify-${randomUUID()}@cloud-storage-test.invalid`;
const secondEmail = `verify-${randomUUID()}@cloud-storage-test.invalid`;
const legacyEmail = `legacy-${randomUUID()}@cloud-storage-test.invalid`;
const passed = [];
let cookie;
let stage = "initial rendering";
let trigger;
let ownerId;
async function request(route, options = {}) {
	return fetch(base + route, { redirect: "manual", ...options, headers: {
		origin, "x-forwarded-proto": "https", "x-deployment-token": process.env.DEPLOYMENT_TOKEN,
		...(cookie ? { cookie } : {}), ...options.headers,
	} });
}
const post = (route, data) => request(route, { method: "POST", body: new URLSearchParams(data) });
async function state() { const response = await post("/__deployment/state", { email }); assert.equal(response.status, 200); return response.json(); }
async function login(userEmail) {
	cookie = undefined;
	const response = await post("/login", { email: userEmail, password });
	assert.equal(response.status, 302);
	assert.equal(response.headers.get("location"), "/");
	const value = response.headers.getSetCookie()[0];
	assert.match(value, /; Secure/); assert.match(value, /; HttpOnly/); assert.match(value, /; SameSite=Lax/);
	cookie = value.split(";")[0];
	return cookie;
}
async function upload(route, name, bytes, type = "text/plain") {
	const body = new FormData(); body.append("file", new Blob([bytes], { type }), name);
	return request(route, { method: "POST", body });
}
async function sql(command) {
	await mkdir("output", { recursive: true });
	await writeFile("output/worker-verification.sql", command);
	const result = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "cloud-storage", remote ? "--remote" : "--local", "--config", "workers/application/wrangler.jsonc", "--file", "output/worker-verification.sql"], { encoding: "utf8", timeout: 60_000 });
	assert.equal(result.status, 0, "Verification SQL operation failed.");
}
try {
	assert.equal((await request("/")).status, 200);
	assert.equal((await request("/scripts/interface.js")).status, 200);
	assert.equal((await request("/files")).status, 303);
	for (const address of [email, secondEmail]) assert.equal((await post("/register", { email: address, password, confirmPassword: password })).status, 303);
	await login(email);
	const ownerCookie = cookie;
	stage = "folder and file operations";
	const created = await post("/folders", { name: "  Verification folder  " });
	assert.equal(created.status, 303);
	const folderPath = created.headers.get("location");
	assert.match(await (await request(folderPath)).text(), /Verification folder/);
	const bytes = Buffer.from("Cloud Storage verified contents.\n");
	assert.equal((await upload(folderPath + "/files", "folder-notes.txt", bytes)).status, 303);
	assert.equal((await upload("/files", "root-notes.txt", bytes)).status, 303);
	let inventory = await state(); ownerId = inventory.ownerId;
	assert.match(ownerId, /^[0-9a-f-]{36}$/i);
	assert.equal(inventory.files.length, 2); assert.equal(inventory.r2Objects, 2); assert.equal(inventory.reservations, 0);
	const file = inventory.files.find((entry) => entry.folderId !== null);
	const details = await request(`/files/${file.id}`);
	assert.equal(details.status, 200); assert.match(await details.text(), /stored-preview-toggle/);
	for (const action of ["preview", "download"]) {
		const response = await request(`/files/${file.id}/${action}`);
		assert.equal(response.status, 200); assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
		assert.match(response.headers.get("content-disposition"), /attachment/);
	}
	assert.equal((await post(folderPath + "/rename", { name: "Renamed verification" })).status, 303);
	assert.match(await (await request(folderPath)).text(), /Renamed verification/);
	assert.equal((await post(folderPath + "/rename", { name: "" })).status, 400);
	passed.push("folder creation, listing, rename validation, file details, preview and exact download bytes");
	stage = "direct access protection";
	await login(secondEmail);
	for (const route of [folderPath, `/files/${file.id}`, `/files/${file.id}/preview`, `/files/${file.id}/download`, "/folders/nope", "/files/nope"]) assert.equal((await request(route)).status, 404);
	assert.equal((await upload(folderPath + "/files", "foreign.txt", bytes)).status, 404);
	assert.equal((await post(folderPath + "/rename", { name: "Foreign rename" })).status, 404);
	assert.equal((await post(folderPath + "/delete", {})).status, 404);
	cookie = undefined;
	assert.equal((await request(`/files/${file.id}/download`)).status, 303);
	cookie = ownerCookie;
	assert.equal((await state()).r2Objects, 2);
	passed.push("direct anonymous, malformed-ID and cross-user request rejection before upload writes");
	stage = "upload validation";
	assert.equal((await upload("/files", "bad.exe", bytes, "application/octet-stream")).status, 400);
	assert.equal((await upload("/files", "bad.png", bytes, "text/plain")).status, 400);
	assert.equal((await post("/files", {})).status, 400);
	assert.equal((await upload("/files", "oversized.txt", new Uint8Array(10_000_001))).status, 413);
	assert.equal((await state()).r2Objects, 2);
	assert.equal((await upload("/files", "maximum.txt", new Uint8Array(10_000_000))).status, 303);
	passed.push("reported type validation, missing file, oversized rejection and exact 10,000,000-byte acceptance");
	stage = "metadata failure cleanup";
	trigger = `verify_failure_${randomUUID().replaceAll("-", "")}`;
	await sql(`CREATE TRIGGER ${trigger} BEFORE INSERT ON File WHEN NEW.ownerId = '${ownerId}' BEGIN SELECT RAISE(ABORT, 'Verification metadata failure'); END;`);
	const beforeFailure = await state();
	assert.equal((await upload("/files", "failed-metadata.txt", bytes)).status, 500);
	const afterFailure = await state();
	assert.equal(afterFailure.r2Objects, beforeFailure.r2Objects); assert.equal(afterFailure.files.length, beforeFailure.files.length); assert.equal(afterFailure.reservations, 0);
	await sql(`DROP TRIGGER ${trigger};`); trigger = undefined;
	passed.push("failed metadata insertion removes its R2 object and storage reservation");
	stage = "atomic folder deletion";
	assert.equal((await post(folderPath + "/delete", {})).status, 303);
	assert.equal((await request(folderPath)).status, 404);
	assert.equal((await state()).files.find((entry) => entry.id === file.id).folderId, null);
	assert.deepEqual(Buffer.from(await (await request(`/files/${file.id}/download`)).arrayBuffer()), bytes);
	passed.push("folder deletion atomically preserves files and bytes as Unfiled");
	stage = "concurrent folder deletion and upload";
	const racing = await post("/folders", { name: "Concurrent verification" });
	const racingPath = racing.headers.get("location");
	const [racingUpload, racingDelete] = await Promise.all([upload(racingPath + "/files", "race.txt", bytes), post(racingPath + "/delete", {})]);
	assert.equal(racingDelete.status, 303); assert.ok([303, 404].includes(racingUpload.status));
	const afterRace = await state(); assert.equal(afterRace.r2Objects, afterRace.files.length); assert.equal(afterRace.reservations, 0);
	assert.ok(afterRace.files.every((entry) => entry.folderId === null));
	passed.push("concurrent folder deletion/upload leaves no dangling folder, object or reservation");
	stage = "atomic storage quota";
	const quotaRows = Array.from({ length: 10 }, (_, index) => `INSERT INTO UploadReservation VALUES ('${randomUUID()}', '${ownerId}', 10000000, '${ownerId}/quota-test-${index}', ${Date.now()});`).join("\n");
	try {
		await sql(quotaRows);
		assert.equal((await upload("/files", "over-quota.txt", bytes)).status, 413);
		assert.equal((await state()).r2Objects, afterRace.r2Objects);
	} finally { await sql(`DELETE FROM UploadReservation WHERE ownerId = '${ownerId}' AND storageKey LIKE '${ownerId}/quota-test-%';`); }
	passed.push("reserved bytes enforce storage quota before R2 writes");
	stage = "legacy account authentication";
	cookie = undefined;
	assert.equal((await post("/__deployment/legacy", { email: legacyEmail, passwordHash: await hashPassword(password) })).status, 201);
	const wrong = await post("/login", { email: legacyEmail, password: "incorrect password" });
	assert.equal(wrong.headers.get("location"), "/login?error=credentials");
	await login(legacyEmail);
	assert.equal((await request("/files")).status, 200);
	assert.equal((await post("/logout", {})).status, 303);
	assert.equal((await request("/files")).status, 303);
	passed.push("existing Argon2id credentials, wrong-password rejection, secure sessions and logout cleanup");
	console.log({ origin: base, passed });
} catch (error) {
	console.error("Application verification failed", { stage, code: error.code ?? error.name, detail: error.actual !== undefined ? `actual ${error.actual}, expected ${error.expected}` : "See isolated diagnostics." });
	process.exitCode = 1;
} finally {
	if (trigger) await sql(`DROP TRIGGER IF EXISTS ${trigger};`);
	const response = await post("/__deployment/cleanup", {});
	assert.equal(response.status, 200, "Synthetic cleanup failed.");
	console.log("Isolated verification data removed.");
}
