import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

try {
	await writeFile(new URL("../workers/compatibility/.dev.vars", import.meta.url),
		`SESSION_SECRET=${randomBytes(32).toString("hex")}\nPROBE_TOKEN=${randomBytes(32).toString("hex")}\n`,
		{ flag: "wx" });
	console.log("Generated local compatibility secrets in the ignored .dev.vars file.");
} catch (error) {
	if (error.code !== "EEXIST") throw error;
	console.log("Existing compatibility secrets retained.");
}
