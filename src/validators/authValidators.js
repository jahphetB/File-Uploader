import { body } from "express-validator";

export const registrationValidators = [
	body("email")
		.isString()
		.withMessage("Enter a valid email address.")
		.bail()
		.trim()
		.toLowerCase()
		.isEmail()
		.withMessage("Enter a valid email address."),

	body("password")
		.isString()
		.withMessage("Enter a password.")
		.bail()
		.isLength({ min: 6, max: 128 })
		.withMessage("Your password must contain 6–128 characters."),

	body("confirmPassword")
		.isString()
		.withMessage("Confirm your password.")
		.bail()
		.custom((value, { req }) => value === req.body?.password)
		.withMessage("Passwords do not match."),
];

export const loginValidators = [
	body("email")
		.isString()
		.withMessage("Enter a valid email address.")
		.bail()
		.trim()
		.toLowerCase()
		.isEmail()
		.withMessage("Enter a valid email address."),

	body("password")
		.isString()
		.withMessage("Enter your password.")
		.bail()
		.isLength({ min: 6, max: 128 })
		.withMessage("Your password must contain 6–128 characters."),
];