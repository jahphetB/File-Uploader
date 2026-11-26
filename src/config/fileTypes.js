export const MAX_FILE_SIZE = 10_000_000;

export const ALLOWED_FILE_TYPES = new Map([
	[".pdf", "application/pdf"],
	[".jpg", "image/jpeg"],
	[".jpeg", "image/jpeg"],
	[".png", "image/png"],
	[".txt", "text/plain"],
]);

export const ACCEPTED_EXTENSIONS = [...ALLOWED_FILE_TYPES.keys()].join(",");
export const PREVIEW_TYPES = Object.fromEntries(ALLOWED_FILE_TYPES);
