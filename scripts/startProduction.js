import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { getRuntimeSettings } from "../src/config/runtime.js";

process.env.NODE_ENV = "production";
getRuntimeSettings();

const cli = fileURLToPath(new URL("../node_modules/prisma/build/index.js", import.meta.url));
const migration = spawnSync(process.execPath, [cli, "migrate", "deploy"], { stdio: "inherit" });
if (migration.error || migration.status !== 0) {
	console.error("Production startup stopped because migrations did not complete.");
	process.exitCode = 1;
} else {
	await import("../src/server.js");
}
