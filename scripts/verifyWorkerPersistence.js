import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, rm } from "node:fs/promises";
import { hashPassword } from "../src/services/passwordService.js";

const base = "https://cloud-storage.jahphet.workers.dev";
const mode = process.argv[2];
const fixturePath = "output/worker-persistence.json";
const headers = { origin: base, "x-deployment-token": process.env.DEPLOYMENT_TOKEN };
async function post(route, fields, cookie) {
	return fetch(base + route, { method: "POST", redirect: "manual", headers: { ...headers, ...(cookie ? { cookie } : {}) }, body: new URLSearchParams(fields) });
}
if (mode === "prepare") {
	const email = `persist-${randomUUID()}@cloud-storage-test.invalid`;
	const password = randomUUID();
	assert.equal((await post("/__deployment/legacy", { email, passwordHash: await hashPassword(password) })).status, 201);
	const response = await post("/login", { email, password }); assert.equal(response.status, 302);
	const cookie = response.headers.getSetCookie()[0].split(";")[0];
	const bytes = "Persisted across a real Worker redeployment.\n";
	const body = new FormData(); body.append("file", new Blob([bytes], { type: "text/plain" }), "redeployment.txt");
	assert.equal((await fetch(base + "/files", { method: "POST", redirect: "manual", headers: { ...headers, cookie }, body })).status, 303);
	const state = await (await post("/__deployment/state", { email }, cookie)).json();
	assert.equal(state.files.length, 1);
	await writeFile(fixturePath, JSON.stringify({ cookie, email, fileId: state.files[0].id, bytes }), { mode: 0o600 });
	console.log("Legacy-account session and private file prepared for a real redeployment.");
} else if (mode === "verify") {
	const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
	const get = (route) => fetch(base + route, { redirect: "manual", headers: { ...headers, cookie: fixture.cookie } });
	assert.equal((await get("/files")).status, 200);
	for (const action of ["preview", "download"]) {
		const response = await get(`/files/${fixture.fileId}/${action}`);
		assert.equal(response.status, 200); assert.equal(await response.text(), fixture.bytes);
	}
	assert.equal((await post("/logout", {}, fixture.cookie)).status, 303);
	assert.equal((await get("/files")).status, 303);
	assert.equal((await post("/__deployment/cleanup", {})).status, 200);
	await rm(fixturePath);
	console.log("Existing signed session, private preview and exact download bytes survived redeployment. Fixture removed.");
} else throw new Error("Use prepare or verify.");
