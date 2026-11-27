import assert from "node:assert/strict";
import test from "node:test";
import { summarizeTraces } from "../scripts/summarizeWorkerCompatibility.js";

test("deployed trace reports use CPU metrics and exclude headers, bodies and log messages", () => {
	const event = {
		scriptName: "cloud-storage-compat", scriptVersion: { id: "test-version" }, outcome: "ok", cpuTime: 3, wallTime: 999,
		event: { request: { method: "POST", url: "https://example.test/login", headers: { authorization: "secret-token" }, body: "secret-password" }, response: { status: 302 } },
		logs: [{ message: ["secret-log"] }],
	};
	const report = summarizeTraces(JSON.stringify(event), "test-version");
	assert.equal(report.authenticationWithinBudget, true);
	assert.equal(report.observations[0].cpuTimeMs, 3);
	assert.doesNotMatch(JSON.stringify(report), /secret/);
	assert.equal(summarizeTraces(JSON.stringify({ ...event, cpuTime: 200 })).authenticationWithinBudget, false);
	assert.equal(summarizeTraces(JSON.stringify({ ...event, cpuTime: undefined })).authenticationWithinBudget, false);
	assert.equal(summarizeTraces(JSON.stringify(event), "different-version").authenticationSamples, 0);
});
