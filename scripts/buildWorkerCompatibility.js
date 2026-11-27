import { readdir, readFile, mkdir, writeFile, cp } from "node:fs/promises";
import path from "node:path";
import ejs from "ejs";

const root = process.cwd();
const views = path.join(root, "src", "views");
const target = path.join(root, "workers", "compatibility");
const entries = [];
const viewLocals = ["title", "currentUser", "active", "mainId", "error", "errors", "name", "email", "created",
	"folders", "folder", "files", "file", "previewId", "inputId", "previewUrl", "fileName", "fileType",
	"previewTypes", "maxPreviewSize", "uploadAction", "acceptedExtensions", "maxFileSizeMb"];
async function compile(directory) {
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const file = path.join(directory, entry.name);
		if (entry.isDirectory()) await compile(file);
		else if (entry.name.endsWith(".ejs")) {
			const key = path.relative(views, file).replaceAll("\\", "/").replace(/\.ejs$/, "");
			// EJS 7 exposes Template.source; runtime compilation and `with` are unnecessary.
			const template = new ejs.Template(await readFile(file, "utf8"), {
				compileDebug: false, _with: false, destructuredLocals: viewLocals,
			});
			template.compile();
			const compiled = `function render(locals, escapeFn, include) {\n${template.source}\n}`;
			entries.push(`${JSON.stringify(key)}: ${compiled}`);
		}
	}
}
await compile(views);
await mkdir(path.join(target, "generated"), { recursive: true });
await writeFile(path.join(target, "generated", "views.js"), `export const views = {\n${entries.join(",\n")}\n};\n`);
await cp(path.join(root, "public"), path.join(target, "assets"), { recursive: true });
await cp(path.join(root, "src", "styles"), path.join(target, "assets", "styles"), { recursive: true });
if (process.argv.includes("--application")) {
	const application = path.join(root, "workers", "application");
	await cp(path.join(target, "assets"), path.join(application, "assets"), { recursive: true });
	const shim = await readFile(path.join(root, "node_modules", "argon2-browser", "dist", "argon2.js"), "utf8");
	await mkdir(path.join(application, "generated"), { recursive: true });
	await writeFile(path.join(application, "generated", "argon2Module.js"), `// Generated from the installed Argon2 browser WASM loader.\nexport function createArgon2Module(wasmModule) {\nreturn new Promise((resolve, reject) => {\nconst process = undefined; const window = undefined; const importScripts = undefined;\nconst module = { exports: {} }; const exports = module.exports;\nconst require = () => { throw new Error("Unexpected legacy runtime import"); };\nconst self = { Module: { printErr() {}, onAbort: reject, postRun() { resolve(self.Module); }, instantiateWasm(imports, receive) { const instance = new WebAssembly.Instance(wasmModule, imports); receive(instance, wasmModule); return instance.exports; } } };\n${shim}\n});\n}\n`);
}
console.log(`Compiled ${entries.length} EJS templates and copied existing assets.`);
