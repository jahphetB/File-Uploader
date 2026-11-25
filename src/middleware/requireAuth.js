export function requireAuth(req, res, next) {
	res.set("Cache-Control", "no-store");

	if (!req.isAuthenticated()) {
		return res.redirect(303, "/login");
	}

	return next();
}