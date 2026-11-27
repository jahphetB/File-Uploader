import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";

test("precompiled existing EJS views preserve UI and escape account identities", {
	skip: !existsSync(new URL("../workers/compatibility/generated/views.js", import.meta.url)),
}, async () => {
	const { renderView } = await import("../workers/compatibility/renderViews.js");
	const html = renderView("home", { title: "Cloud Storage", currentUser: { email: "<script>example</script>" } });
	assert.match(html, /id="theme-toggle"/);
	assert.match(html, /id="account-menu"/);
	assert.match(html, /id="header-logout-form"/);
	assert.match(html, /&lt;script&gt;example&lt;\/script&gt;/);
	assert.doesNotMatch(html, /<script>example<\/script>/);
	assert.match(renderView("home", { title: "Cloud Storage", currentUser: null }), /Your files, accessible anywhere\./);
});
