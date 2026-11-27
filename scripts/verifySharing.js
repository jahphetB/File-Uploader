import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { verifySharing } from "../tests/helpers/sharingFlows.js";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:8787").origin;
const origin = "https://cloud-storage.jahphet.workers.dev";
assert.ok(process.env.DEPLOYMENT_TOKEN, "Temporary deployment access is required for isolated cleanup.");
const headers = { "x-deployment-token": process.env.DEPLOYMENT_TOKEN, "x-forwarded-proto": "https" };
const accounts = [];
try {
	const passed = await verifySharing({ base, origin, headers, accounts, async expireLink(token) {
		assert.match(token, /^[a-f0-9]{64}$/);
		await mkdir("output", { recursive: true });
		await writeFile("output/sharing-verification.sql", `UPDATE ShareLink SET expiresAt = '2000-01-01T00:00:00.000Z' WHERE token = '${token}';`, { mode: 0o600 });
		const result = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "cloud-storage", base.startsWith("https:") ? "--remote" : "--local", "--config", "workers/application/wrangler.jsonc", "--file", "output/sharing-verification.sql"], { encoding: "utf8", timeout: 60_000 });
		assert.equal(result.status, 0, "Expiring the synthetic link failed.");
	} });
	console.log({ origin: base, passed });
} finally {
	const response = await fetch(base + "/__deployment/cleanup", { method: "POST", headers: { ...headers, origin } });
	assert.equal(response.status, 200, "Synthetic share fixture cleanup failed.");
	console.log("Synthetic sharing accounts, links and files removed.");
}
