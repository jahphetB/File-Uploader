const input = document.getElementById("share-url");
const button = document.getElementById("share-copy");
const status = document.getElementById("share-copy-status");
if (input && button) {
	button.hidden = false;
	button.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(input.value);
			status.textContent = "Link copied.";
		} catch {
			input.focus(); input.select();
			status.textContent = "Select and copy the link above.";
		}
	});
}
