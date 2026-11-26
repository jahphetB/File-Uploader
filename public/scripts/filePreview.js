const TEXT_PREVIEW_BYTES = 100_000;

for (const panel of document.querySelectorAll(".file-preview")) {
	const input = document.getElementById(panel.dataset.inputId);
	const toggle = document.getElementById(`${panel.id}-toggle`);
	const closeButton = panel.querySelector(".preview-close");
	const content = panel.querySelector(".preview-content");
	const status = panel.querySelector(".preview-status");
	const openLink = panel.querySelector(".preview-open");
	const types = JSON.parse(panel.dataset.types);
	const maxSize = Number(panel.dataset.maxSize);
	let version = 0;
	let objectUrl;
	let request;

	function clear() {
		version++;
		request?.abort();
		if (objectUrl) URL.revokeObjectURL(objectUrl);
		objectUrl = undefined;
		content.replaceChildren();
		openLink.hidden = true;
		openLink.removeAttribute("href");
	}

	function close() {
		panel.close();
	}

	async function show() {
		clear();
		const current = version;
		panel.showModal();
		document.documentElement.classList.add("preview-active");
		status.textContent = "Loading preview…";
		try {
			let file = input?.files[0];
			const name = file?.name ?? panel.dataset.fileName;
			const type = file?.type ?? panel.dataset.fileType;
			const extension = name.slice(name.lastIndexOf(".")).toLowerCase();
			if (!types[extension] || types[extension] !== type) {
				throw new Error("Preview supports PDF, JPEG, PNG, and TXT files.");
			}
			if (file && file.size > maxSize) throw new Error("Files must be 10 MB or smaller to preview.");
			if (!input) {
				request = new AbortController();
				const response = await fetch(panel.dataset.previewUrl, {
					credentials: "same-origin", cache: "no-store", redirect: "error", signal: request.signal,
				});
				if (!response.ok) throw new Error("Preview is unavailable. Refresh the page and try again.");
				file = await response.blob();
			}
			if (current !== version) return;
			if (!file || file.size > maxSize) throw new Error("Files must be 10 MB or smaller to preview.");
			if (type === "text/plain") {
				const text = await file.slice(0, TEXT_PREVIEW_BYTES).text();
				if (current !== version) return;
				const preview = document.createElement("pre");
				preview.className = "preview-text";
				preview.textContent = text;
				content.append(preview);
				status.textContent = file.size > TEXT_PREVIEW_BYTES
					? `${name} — showing the first 100,000 bytes.` : name;
			} else {
				if (type === "application/pdf") {
					const signature = await file.slice(0, 5).text();
					if (current !== version) return;
					if (signature !== "%PDF-") throw new Error("This file could not be displayed as a PDF.");
				}
				objectUrl = URL.createObjectURL(new Blob([file], { type }));
				const preview = document.createElement(type === "application/pdf" ? "iframe" : "img");
				preview.className = type === "application/pdf" ? "preview-document" : "preview-image";
				if (type === "application/pdf") {
					preview.title = `PDF preview of ${name}`;
					preview.referrerPolicy = "no-referrer";
					openLink.href = objectUrl;
					openLink.hidden = false;
				} else {
					preview.alt = `Preview of ${name}`;
					preview.onerror = () => {
						if (current === version) {
							content.replaceChildren();
							status.textContent = "This file could not be displayed as an image.";
						}
					};
				}
				preview.src = objectUrl;
				content.append(preview);
				status.textContent = type === "application/pdf"
					? `${name} — if the embedded preview is unavailable, open it in a new tab.` : name;
			}
		} catch (error) {
			if (current === version && error.name !== "AbortError") {
				status.textContent = error instanceof TypeError
					? "Preview is unavailable. Refresh the page and try again." : error.message;
			}
		}
	}

	toggle.addEventListener("click", show);
	closeButton.addEventListener("click", close);
	panel.addEventListener("close", () => {
		clear();
		document.documentElement.classList.remove("preview-active");
	});
	panel.addEventListener("click", (event) => {
		const bounds = panel.getBoundingClientRect();
		if (event.target === panel && (event.clientX < bounds.left || event.clientX > bounds.right
			|| event.clientY < bounds.top || event.clientY > bounds.bottom)) close();
	});
	input?.addEventListener("change", () => {
		clear();
		if (panel.open) close();
		toggle.hidden = !input.files.length;
	});
	window.addEventListener("pagehide", () => {
		close();
		clear();
		document.documentElement.classList.remove("preview-active");
	});
}
