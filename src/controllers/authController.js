import { matchedData, validationResult } from "express-validator";
import { registerUser } from "../services/authService.js";
import passport from "../config/passport.js";
import {
	SESSION_COOKIE_NAME,
	SESSION_COOKIE_OPTIONS,
} from "../middleware/sessionMiddleware.js";

function renderLogin(res, { status = 200, email = "", errors = [] } = {}) {
	return res.status(status).render("auth/login", {
		title: "Log in",
		email,
		errors,
	});
}

export function showLogin(req, res) {
	if (req.isAuthenticated()) {
		return res.redirect("/");
	}

	const errors = req.query.error === "credentials"
		? [{
			field: "credentials",
			message: "Email or password is incorrect.",
		}]
		: [];

	return renderLogin(res, { errors });
}

export function submitLogin(req, res, next) {
	if (req.isAuthenticated()) {
		return res.redirect(303, "/");
	}

	const validation = validationResult(req);

	if (!validation.isEmpty()) {
		return renderLogin(res, {
			status: 400,
			email: typeof req.body?.email === "string" ? req.body.email : "",
			errors: validation.array({ onlyFirstError: true }).map((error) => ({
				field: error.path,
				message: error.msg,
			})),
		});
	}

	return passport.authenticate("local", {
		successRedirect: "/",
		failureRedirect: "/login?error=credentials",
	})(req, res, next);
}

export function logout(req, res, next) {
	req.logout((error) => {
		if (error) {
			return next(error);
		}

		req.session.destroy((error) => {
			if (error) {
				return next(error);
			}

			res.clearCookie(SESSION_COOKIE_NAME, SESSION_COOKIE_OPTIONS);
			return res.redirect(303, "/login");
		});
	});
}

function renderRegister(
	res,
	{ status = 200, email = "", errors = [], created = false } = {},
) {
	return res.status(status).render("auth/register", {
		title: "Create account",
		email,
		errors,
		created,
	});
}

export function showRegister(req, res) {
	return renderRegister(res, {
		created: req.query.created === "1",
	});
}

export async function submitRegister(req, res) {
	const validation = validationResult(req);

	if (!validation.isEmpty()) {
		return renderRegister(res, {
			status: 400,
			email: typeof req.body?.email === "string" ? req.body.email : "",
			errors: validation.array({ onlyFirstError: true }).map((error) => ({
				field: error.path,
				message: error.msg,
			})),
		});
	}

	const { email, password } = matchedData(req);

	try {
		const user = await registerUser({ email, password });

		if (!user) {
			return renderRegister(res, {
				status: 409,
				email,
				errors: [{
					field: "email",
					message: "An account with this email already exists.",
				}],
			});
		}

		return res.redirect(303, "/register?created=1");
	} catch (error) {
		console.error("Registration failed:", error);

		return renderRegister(res, {
			status: 500,
			email,
			errors: [{
				field: "form",
				message: "We couldn't create your account. Please try again.",
			}],
		});
	}
}