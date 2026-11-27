import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";

test("precompiled existing EJS views preserve UI and escape account identities", {
	skip: !existsSync(new URL("../workers/application/generated/views.js", import.meta.url)),
}, async () => {
	const { renderView } = await import("../workers/application/renderViews.js");
	const html = renderView("home", { title: "Cloud Storage", currentUser: { email: "<script>example</script>" } });
	assert.match(html, /id="theme-toggle"/);
	assert.match(html, /id="account-menu"/);
	assert.match(html, /id="header-logout-form"/);
	assert.match(html, /&lt;script&gt;example&lt;\/script&gt;/);
	assert.doesNotMatch(html, /<script>example<\/script>/);
	assert.match(renderView("home", { title: "Cloud Storage", currentUser: null }), /Your files, accessible anywhere\./);
	const sharedFolder = renderView("shares/folder", {
		title: "Shared folder", currentUser: null, folder: { name: "<script>folder</script>" },
		files: [{ id: "file-id", originalName: "<img src=x onerror=alert(1)>.txt", size: 12 }],
		shareBase: `/s/${"a".repeat(64)}`, expiresAt: new Date("2030-01-01"),
	});
	assert.match(sharedFolder, /&lt;script&gt;folder&lt;\/script&gt;/);
	assert.match(sharedFolder, /&lt;img src=x onerror=alert\(1\)&gt;\.txt/);
	assert.doesNotMatch(sharedFolder, /<script>folder|<img src=x/);
});
