import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

export function summarizeTraces(source, versionId, scriptName = "cloud-storage-compat") {
	const events = [];
	let start = -1, depth = 0, quoted = false, escaped = false;
	for (let index = 0; index < source.length; index++) {
		const character = source[index];
		if (start < 0) {
			if (character === "{") { start = index; depth = 1; }
			continue;
		}
		if (quoted) {
			if (escaped) escaped = false;
			else if (character === "\\") escaped = true;
			else if (character === '"') quoted = false;
			continue;
		}
		if (character === '"') quoted = true;
		else if (character === "{") depth++;
		else if (character === "}" && --depth === 0) {
			try { events.push(JSON.parse(source.slice(start, index + 1))); } catch {}
			start = -1;
		}
	}
	const observations = events.filter((event) => event.scriptName === scriptName
		&& (!versionId || event.scriptVersion?.id === versionId)).map((event) => ({
		versionId: event.scriptVersion?.id,
		method: event.event?.request?.method,
		route: event.event?.request?.url ? new URL(event.event.request.url).pathname.replace(/\/[0-9a-f-]{36}(?=\/|$)/gi, "/:fileId") : null,
		status: event.event?.response?.status,
		outcome: event.outcome,
		cpuTimeMs: typeof event.cpuTime === "number" ? event.cpuTime : null,
		wallTimeMs: typeof event.wallTime === "number" ? event.wallTime : null,
	}));
	const authentication = observations.filter((event) => event.method === "POST" && ["/register", "/login"].includes(event.route));
	return {
		worker: scriptName, versionId, cpuBudgetMs: 10,
		authenticationSamples: authentication.length,
		authenticationWithinBudget: authentication.length > 0 && authentication.every((event) =>
			event.cpuTimeMs !== null && event.cpuTimeMs <= 10 && event.outcome === "ok" && event.status < 400),
		observations,
	};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const buffer = await readFile(process.argv[2] ?? "output/compatibility-tail.jsonl");
	const source = buffer[0] === 255 && buffer[1] === 254 ? buffer.toString("utf16le") : buffer.toString("utf8");
	const scriptName = process.argv[4] ?? "cloud-storage-compat";
	const report = summarizeTraces(source, process.argv[3] === "all" ? undefined : process.argv[3], scriptName);
	await writeFile(scriptName === "cloud-storage-compat" ? "output/compatibility-cpu-report.json" : "output/application-cpu-report.json", JSON.stringify(report, null, "\t") + "\n");
	console.log(JSON.stringify(report, null, "\t"));
}
