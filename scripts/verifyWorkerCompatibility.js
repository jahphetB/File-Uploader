import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const base = new URL(process.argv[2] ?? process.env.WORKER_PROBE_ORIGIN).origin;
assert.ok(base.startsWith("https://") || base.startsWith("http://localhost:"));
assert.ok(process.env.PROBE_TOKEN, "PROBE_TOKEN is required.");
const token = `Bearer ${process.env.PROBE_TOKEN}`;
const origin = process.env.WORKER_PROBE_APP_ORIGIN ?? base;
const password = randomUUID();
const email = `probe-${randomUUID()}@worker-probe.invalid`;
let cookie;
const stages = [];
async function request(route, options = {}) {
	return fetch(base + route, { ...options, redirect: "manual", headers: {
		authorization: token, origin, "x-forwarded-proto": "https", ...(cookie ? { cookie } : {}), ...options.headers,
	} });
}
async function post(route, fields) {
	return request(route, { method: "POST", body: new URLSearchParams(fields) });
}
try {
	assert.equal((await fetch(base + "/")).status, 404);
	const home = await request("/");
	assert.equal(home.status, 200);
	assert.match(await home.text(), /Your files, accessible anywhere/);
	assert.equal((await request("/styles/global.css")).status, 200);
	stages.push("existing Express/EJS rendering and assets");
	assert.equal((await post("/register", { email, password, confirmPassword: password })).status, 303);
	const login = await post("/login", { email, password });
	assert.equal(login.status, 302);
	const setCookie = login.headers.getSetCookie()[0];
	assert.match(setCookie, /; Secure/);
	assert.match(setCookie, /; HttpOnly/);
	assert.match(setCookie, /; SameSite=Lax/);
	cookie = setCookie.split(";")[0];
	assert.equal((await request("/files")).status, 200);
	stages.push("Prisma D1 registration, Passport login and database session restoration");
	const bytes = Buffer.from("Cloud Storage private R2 compatibility verification.\n");
	const body = new FormData();
	body.append("file", new Blob([bytes], { type: "text/plain" }), "compatibility.txt");
	const upload = await request("/files", { method: "POST", body });
	assert.equal(upload.status, 201);
	const file = await upload.json();
	const download = await request(`/files/${file.id}/download`);
	assert.equal(download.status, 200);
	assert.match(download.headers.get("content-disposition"), /attachment.*compatibility\.txt/);
	assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
	stages.push("private R2 upload and byte-identical attachment download");
	const ownerCookie = cookie;
	cookie = undefined;
	const otherEmail = `probe-${randomUUID()}@worker-probe.invalid`;
	assert.equal((await post("/register", { email: otherEmail, password, confirmPassword: password })).status, 303);
	const otherLogin = await post("/login", { email: otherEmail, password });
	cookie = otherLogin.headers.getSetCookie()[0].split(";")[0];
	assert.equal((await request(`/files/${file.id}/download`)).status, 404);
	assert.equal((await post("/__probe/expire", { email: otherEmail })).status, 204);
	assert.equal((await request("/files")).status, 303);
	cookie = ownerCookie;
	assert.equal((await post("/logout", {})).status, 303);
	assert.equal((await request("/files")).status, 303);
	stages.push("direct cross-user download rejection, expired sessions and destroyed logout session");
	console.log({ origin: base, passed: stages, cpuStatus: "Requires Cloudflare invocation CPU metrics; elapsed request time is not a CPU measurement." });
} finally {
	const cleanup = await post("/__probe/cleanup", {});
	assert.equal(cleanup.status, 200, "Synthetic data cleanup failed.");
	console.log("Synthetic test data cleanup passed.");
}
