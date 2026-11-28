const dialog = document.getElementById("share-dialog");
const content = document.getElementById("share-dialog-content");
const status = document.getElementById("share-dialog-status");
let request;
let version = 0;

function enableCopy(root) {
	const button = root.querySelector("#share-copy");
	if (button) button.hidden = false;
}
enableCopy(document);

async function loadSettings(url, options = {}) {
	request?.abort();
	request = new AbortController();
	const current = ++version;
	status.textContent = "Loading sharing settings…";
	const buttons = content.querySelectorAll('button[type="submit"]');
	buttons.forEach((button) => { button.disabled = true; });
	try {
		const response = await fetch(url, {
			...options, credentials: "same-origin", cache: "no-store", redirect: "error",
			headers: { "X-Share-Dialog": "1" }, signal: request.signal,
		});
		if (!response.ok && response.status !== 400) throw new Error("Sharing is unavailable. Close this popup and refresh the page to try again.");
		const html = await response.text();
		if (current !== version || !dialog.open) return;
		// The authenticated endpoint renders and escapes this EJS fragment.
		content.innerHTML = html;
		enableCopy(content);
		status.textContent = "";
	} catch (error) {
		if (current === version && error.name !== "AbortError") status.textContent = error.message === "Sharing is unavailable. Close this popup and refresh the page to try again."
			? error.message : "Sharing could not be updated. Close this popup and reopen it to check the latest settings.";
	} finally {
		buttons.forEach((button) => { button.disabled = false; });
	}
}

document.addEventListener("click", async (event) => {
	const trigger = event.target.closest("a[data-share-dialog]");
	if (trigger && dialog && typeof dialog.showModal === "function" && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
		event.preventDefault();
		content.replaceChildren();
		document.getElementById("share-dialog-title").textContent = trigger.dataset.shareTitle;
		dialog.showModal();
		document.documentElement.classList.add("share-dialog-active");
		await loadSettings(trigger.href);
		return;
	}
	const copy = event.target.closest("#share-copy");
	if (!copy) return;
	const settings = copy.closest("#share-settings");
	const input = settings.querySelector("#share-url");
	const copyStatus = settings.querySelector("#share-copy-status");
	try {
		await navigator.clipboard.writeText(input.value);
		copyStatus.textContent = "Link copied.";
	} catch {
		input.focus(); input.select();
		copyStatus.textContent = "Select and copy the link above.";
	}
});

document.addEventListener("submit", async (event) => {
	const form = event.target;
	if (!dialog?.contains(form) || !form.matches(".share-form, .share-revoke-form")) return;
	event.preventDefault();
	await loadSettings(form.action, { method: "POST", body: new URLSearchParams(new FormData(form)) });
});

if (dialog) {
	document.getElementById("share-dialog-close").addEventListener("click", () => dialog.close());
	dialog.addEventListener("close", () => {
		version++; request?.abort(); content.replaceChildren();
		document.documentElement.classList.remove("share-dialog-active");
	});
	dialog.addEventListener("click", (event) => {
		const bounds = dialog.getBoundingClientRect();
		if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
	});
}
