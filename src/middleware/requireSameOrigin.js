const configuredOrigin = process.env.APP_ORIGIN;

if (!configuredOrigin) {
	throw new Error("APP_ORIGIN is required.");
}

const appOrigin = new URL(configuredOrigin).origin;

export function requireSameOrigin(req, res, next) {
	if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
		return next();
	}

	const source = req.get("origin") ?? req.get("referer");
	let sourceOrigin;

	try {
		sourceOrigin = new URL(source).origin;
	} catch {
		sourceOrigin = null;
	}

	if (sourceOrigin !== appOrigin) {
		return res.status(403).type("text").send(
			"Form submission rejected. Open the app and submit the form again.",
		);
	}

	return next();
}