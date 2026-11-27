import { posix } from "node:path";
import { views } from "./generated/views.js";

function escapeHtml(value) {
	const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&#34;", "'": "&#39;" };
	return String(value ?? "").replace(/[&<>"']/g, (character) => entities[character]);
}

export function renderView(name, data) {
	const key = name.replace(/\.ejs$/, "");
	const view = views[key];
	if (!view) throw new Error("Unknown view.");
	return view(data, escapeHtml, (includeName, locals) => {
		const resolved = posix.normalize(posix.join(posix.dirname(key), includeName));
		return renderView(resolved, { ...data, ...locals });
	});
}

export function configureViews(app) {
	app.render = (name, options, callback) => {
		try { callback(null, renderView(name, { ...app.locals, ...options._locals, ...options })); }
		catch (error) { callback(error); }
	};
}
