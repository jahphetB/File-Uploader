import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function verifySharing({ base, origin, headers = {}, expireLink, accounts }) {
	const passed = [];
	const password = randomUUID();
	const request = (path, cookie, options = {}) => fetch(base + path, {
		redirect: "manual", ...options,
		headers: { ...headers, ...(cookie ? { cookie } : {}), ...options.headers },
	});
	const post = (path, cookie, fields, source = origin) => request(path, cookie, {
		method: "POST", headers: { origin: source }, body: new URLSearchParams(fields),
	});
	const upload = (path, cookie, name, contents) => {
		const body = new FormData(); body.append("file", new Blob([contents], { type: "text/plain" }), name);
		return request(path, cookie, { method: "POST", headers: { origin }, body });
	};
	const fileId = (html, name) => {
		const match = [...html.matchAll(/id="file-name-([0-9a-f-]{36})"[^>]*>([^<]*)</g)].find((entry) => entry[2].trim() === name);
		assert.ok(match, "Uploaded file was not listed."); return match[1];
	};
	async function link(path, cookie, days = "7") {
		assert.equal((await post(path, cookie, { days })).status, 303);
		const response = await request(path, cookie); assert.equal(response.status, 200);
		const html = await response.text();
		const url = html.match(/id="share-url"[^>]*value="([^"]+)"/)?.[1];
		assert.ok(url, "Share URL missing.");
		const pathname = new URL(url).pathname;
		assert.match(pathname, /^\/s\/[a-f0-9]{64}$/);
		const expiry = Date.parse(html.match(/id="share-expiry-time"[^>]*datetime="([^"]+)"/)?.[1]);
		assert.ok(Math.abs(expiry - Date.now() - Number(days) * 86_400_000) < 30_000);
		assert.match(await (await request(path, cookie)).text(), new RegExp(pathname));
		return pathname;
	}
	async function unavailable(paths) {
		for (const path of paths) assert.equal((await request(path)).status, 404, "Inactive or out-of-scope share route must return 404.");
	}
	const cookies = [];
	for (let index = 0; index < 2; index++) {
		const email = `sharing-${randomUUID()}@cloud-storage-test.invalid`; accounts.push(email);
		assert.equal((await post("/register", null, { email, password, confirmPassword: password })).status, 303);
		const login = await post("/login", null, { email, password }); assert.equal(login.status, 302);
		cookies.push(login.headers.getSetCookie()[0].split(";")[0]);
	}
	const [owner, other] = cookies;
	const created = await post("/folders", owner, { name: "Shared documents" }); assert.equal(created.status, 303);
	const folderPath = created.headers.get("location");
	const bytes = "Shared contents remain private without a valid link.\n";
	assert.equal((await upload(folderPath + "/files", owner, "shared-note.txt", bytes)).status, 303);
	assert.equal((await upload("/files", owner, "outside-folder.txt", "unshared contents")).status, 303);
	assert.equal((await upload("/files", other, "other-account.txt", "another owner's contents")).status, 303);
	const ownedList = await (await request("/files", owner)).text();
	const sharedId = fileId(ownedList, "shared-note.txt");
	const outsideId = fileId(ownedList, "outside-folder.txt");
	const foreignId = fileId(await (await request("/files", other)).text(), "other-account.txt");
	const fileSettings = `/files/${sharedId}/share`;
	const folderSettings = folderPath + "/share";
	for (const path of [fileSettings, folderSettings]) {
		assert.equal((await request(path, other)).status, 404);
		assert.equal((await post(path, other, { days: "7" })).status, 404);
		assert.equal((await post(path + "/revoke", other, {})).status, 404);
		assert.equal((await post(path, null, { days: "7" })).status, 303);
		assert.equal((await post(path, owner, { days: "7" }, "https://untrusted.example")).status, 403);
	}
	for (const days of ["0", "31", "forever", ""]) assert.equal((await post(fileSettings, owner, { days })).status, 400);
	assert.equal((await post(fileSettings, owner, [["days", "1"], ["days", "7"]])).status, 400);
	const fragment = await request(fileSettings, owner, { headers: { "X-Share-Dialog": "1" } });
	assert.equal(fragment.status, 200);
	const fragmentHtml = await fragment.text();
	assert.match(fragmentHtml, /id="share-settings"/);
	assert.doesNotMatch(fragmentHtml, /<!DOCTYPE|<html/i);
	assert.equal((await request(fileSettings, other, { headers: { "X-Share-Dialog": "1" } })).status, 404);
	passed.push("only owners can create, view, replace or revoke links; source-origin and duration validation");
	let fileLink;
	for (const days of ["1", "7", "30"]) {
		const previous = fileLink; fileLink = await link(fileSettings, owner, days);
		if (previous) { assert.notEqual(fileLink, previous); await unavailable([previous, previous + "/preview", previous + "/download"]); }
	}
	const shared = await request(fileLink); assert.equal(shared.status, 200);
	assert.match(shared.headers.get("cache-control"), /no-store/);
	assert.equal(shared.headers.get("referrer-policy"), "same-origin");
	assert.match(shared.headers.get("x-robots-tag"), /noindex/);
	const html = await shared.text(); assert.match(html, /shared-note.txt/);
	for (const email of accounts) assert.ok(!html.includes(email));
	assert.ok(!html.includes("r2://"));
	for (const action of ["preview", "download"]) {
		const response = await request(fileLink + "/" + action); assert.equal(response.status, 200);
		assert.equal(await response.text(), bytes); assert.match(response.headers.get("content-disposition"), /attachment/);
	}
	assert.equal((await request(`/files/${sharedId}/download`)).status, 303);
	assert.equal((await request(`/files/${sharedId}/download`, other)).status, 404);
	await unavailable([fileLink + `/files/${outsideId}`, "/s/invalid", "/s/" + "f".repeat(64)]);
	passed.push("unguessable reusable links; all three expirations; rotation; anonymous file details, preview and exact download");
	let folderLink = await link(folderSettings, owner);
	const folderResponse = await request(folderLink); assert.equal(folderResponse.status, 200);
	const listing = await folderResponse.text(); assert.match(listing, /shared-note.txt/);
	assert.doesNotMatch(listing, /outside-folder.txt|other-account.txt/);
	assert.equal((await request(folderLink + `/files/${sharedId}`)).status, 200);
	for (const action of ["preview", "download"]) {
		const response = await request(folderLink + `/files/${sharedId}/${action}`);
		assert.equal(response.status, 200); assert.equal(await response.text(), bytes);
	}
	for (const id of [outsideId, foreignId, "invalid"]) await unavailable([`${folderLink}/files/${id}`, `${folderLink}/files/${id}/preview`, `${folderLink}/files/${id}/download`]);
	assert.equal((await post(folderLink, null, { name: "not allowed" })).status, 404);
	assert.equal((await post(folderPath + "/rename", null, { name: "not allowed" })).status, 303);
	assert.equal((await request(folderLink + "/download")).status, 404);
	passed.push("folder links are read-only and reject every file outside the shared folder, including the same owner's other files");
	assert.equal((await upload(folderPath + "/files", owner, "added-later.txt", "new shared contents")).status, 303);
	assert.match(await (await request(folderLink)).text(), /added-later.txt/);
	assert.equal((await post(folderSettings + "/revoke", owner, {})).status, 303);
	await unavailable([folderLink, `${folderLink}/files/${sharedId}`, `${folderLink}/files/${sharedId}/preview`, `${folderLink}/files/${sharedId}/download`]);
	assert.equal((await request(fileLink)).status, 200);
	passed.push("new folder files appear automatically; revoking a folder link blocks all child routes without revoking independent file links");
	folderLink = await link(folderSettings, owner);
	await expireLink(folderLink.split("/").pop());
	await unavailable([folderLink, `${folderLink}/files/${sharedId}`, `${folderLink}/files/${sharedId}/preview`, `${folderLink}/files/${sharedId}/download`]);
	passed.push("expiry is enforced on folder listings, child details, previews and downloads");
	folderLink = await link(folderSettings, owner);
	assert.equal((await post(folderPath + "/delete", owner, {})).status, 303);
	await unavailable([folderLink, `${folderLink}/files/${sharedId}/download`]);
	assert.equal((await request(fileLink + "/download")).status, 200);
	assert.equal((await request(`/files/${sharedId}/download`, owner)).status, 200);
	await expireLink(fileLink.split("/").pop());
	await unavailable([fileLink, fileLink + "/preview", fileLink + "/download"]);
	passed.push("deleting folders invalidates their links and preserves files; expired file links cannot preview or download");
	fileLink = await link(fileSettings, owner);
	assert.equal((await post(fileSettings + "/revoke", other, {})).status, 404);
	assert.equal((await request(fileLink)).status, 200);
	const revoked = await request(fileSettings + "/revoke", owner, { method: "POST", headers: { origin, "X-Share-Dialog": "1" }, body: new URLSearchParams() });
	assert.equal(revoked.status, 200);
	assert.match(await revoked.text(), /id="share-inactive"/);
	await unavailable([fileLink, fileLink + "/download", fileLink + "/preview"]);
	passed.push("only the owner can revoke a file link; revocation immediately blocks all public routes");
	return passed;
}
