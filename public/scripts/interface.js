(() => {
	const key = "cloud-storage.theme";
	let savedTheme;
	try { savedTheme = localStorage.getItem(key); } catch {}
	let dark = savedTheme === "dark" || (savedTheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
	const applyTheme = () => { document.documentElement.dataset.theme = dark ? "dark" : "light"; };
	applyTheme();
	document.addEventListener("DOMContentLoaded", () => {
		const toggle = document.getElementById("theme-toggle");
		const updateToggle = () => {
			const label = dark ? "Switch to day mode" : "Switch to night mode";
			toggle.setAttribute("aria-label", label);
			toggle.title = label;
			toggle.setAttribute("aria-pressed", String(dark));
		};
		if (toggle) {
			toggle.hidden = false;
			updateToggle();
			toggle.addEventListener("click", () => {
				dark = !dark;
				applyTheme();
				updateToggle();
				try { localStorage.setItem(key, dark ? "dark" : "light"); } catch {}
			});
		}
		const menu = document.getElementById("account-menu");
		if (!menu) return;
		const compact = matchMedia("(max-width: 64rem)");
		const syncMenu = () => { menu.open = !compact.matches; };
		const closeMenu = () => {
			if (compact.matches && menu.open) {
				menu.open = false;
				if (menu.contains(document.activeElement)) document.getElementById("account-menu-toggle").focus();
			}
		};
		syncMenu();
		compact.addEventListener("change", syncMenu);
		document.addEventListener("click", (event) => { if (!menu.contains(event.target)) closeMenu(); });
		document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenu(); });
	});
})();
