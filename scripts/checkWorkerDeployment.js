import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const configPath = "workers/compatibility/wrangler.jsonc";
const config = JSON.parse(await readFile(path.join(root, configPath), "utf8"));
const offline = process.argv.includes("--offline");
const localIssues = [];
const remoteIssues = [];
const expectedName = "cloud-storage-compat";
if (config.name !== expectedName) localIssues.push("The isolated Worker name must remain cloud-storage-compat.");
if (config.vars?.APP_ORIGIN !== "https://cloud-storage-compat.jahphet.workers.dev") localIssues.push("APP_ORIGIN does not match the isolated workers.dev address.");
if (!config.workers_dev) localIssues.push("The workers.dev address is disabled.");
if (config.d1_databases?.[0]?.binding !== "DB" || config.d1_databases?.[0]?.database_name !== expectedName) localIssues.push("The isolated D1 binding is incorrect.");
if (config.r2_buckets?.[0]?.binding !== "FILES" || config.r2_buckets?.[0]?.bucket_name !== expectedName) localIssues.push("The isolated R2 binding is incorrect.");
for (const file of [
	"src/generated/d1/client.ts", "workers/compatibility/generated/views.js",
	"workers/compatibility/assets/styles/global.css", "workers/compatibility/assets/scripts/interface.js",
	"workers/compatibility/assets/scripts/filePreview.js", "workers/compatibility/migrations/0001_initial.sql",
]) {
	if (!existsSync(path.join(root, file))) localIssues.push(`Missing build output or migration: ${file}`);
}
const report = {
	checkedAt: new Date().toISOString(),
	worker: expectedName,
	targetOrigin: config.vars?.APP_ORIGIN,
	localReady: localIssues.length === 0,
	localIssues,
	secretsFilePresent: existsSync(path.join(root, "workers/compatibility/.dev.vars")),
	remoteChecked: !offline,
	workersFreeConfirmedByUser: process.env.WORKERS_FREE_CONFIRMED === "true",
	r2Accessible: false,
	r2BucketPresent: false,
	d1Configured: false,
	remoteSecretsVerified: false,
	deployedCpuVerification: "pending",
	remoteIssues,
};
if (!offline) {
	const cli = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
	const run = (args) => spawnSync(process.execPath, [cli, ...args, "--config", configPath], {
		cwd: root, encoding: "utf8", timeout: 60_000,
		env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
	});
	const r2 = run(["r2", "bucket", "list"]);
	report.r2Accessible = r2.status === 0;
	const r2Output = `${r2.stdout ?? ""}\n${r2.stderr ?? ""}`;
	report.r2BucketPresent = report.r2Accessible && new RegExp(`(^|[\\s│])${expectedName}([\\s│]|$)`).test(r2Output);
	if (report.r2Accessible && !report.r2BucketPresent) remoteIssues.push("A separate private cloud-storage-compat R2 bucket must be created.");
	if (!report.r2Accessible) remoteIssues.push(
		r2Output.includes("10042") || /enable R2/i.test(r2Output)
			? "R2 is not activated. Open Cloudflare Storage & databases > R2 > Overview to activate it."
			: "R2 access could not be verified. Check the Cloudflare CLI login and permissions.",
	);
	const d1 = run(["d1", "list", "--json"]);
	if (d1.status === 0) {
		try {
			const databases = JSON.parse(d1.stdout);
			const target = databases.find((database) => database.name === expectedName);
			report.d1Configured = !!target && target.uuid === config.d1_databases[0].database_id;
			if (!report.d1Configured) remoteIssues.push("A separate cloud-storage-compat D1 database must be created or its ID configured.");
		} catch {
			remoteIssues.push("D1 returned an unexpected response; readiness was not assumed.");
		}
	} else remoteIssues.push("D1 access could not be verified. Check the Cloudflare CLI login and permissions.");
}
if (!report.workersFreeConfirmedByUser) remoteIssues.push("Confirm Workers Free in the dashboard. The CLI login cannot read the billing subscription; existing app URLs do not establish the plan.");
report.remoteReady = report.remoteChecked && report.r2Accessible && report.r2BucketPresent && report.d1Configured
	&& report.workersFreeConfirmedByUser && report.secretsFilePresent;
if (!report.secretsFilePresent) remoteIssues.push("Run node scripts/prepareWorkerCompatibility.js to generate local test secrets.");
await mkdir(path.join(root, "output"), { recursive: true });
await writeFile(path.join(root, "output", "cloudflare-readiness.json"), JSON.stringify(report, null, "\t") + "\n");
console.log(JSON.stringify(report, null, "\t"));
process.exitCode = report.localReady && (offline || report.remoteReady) ? 0 : 2;
