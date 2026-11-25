import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import { authenticateUser } from "../services/authService.js";
import { findUserById } from "../repositories/userRepository.js";

passport.use(
	new LocalStrategy(
		{ usernameField: "email" },
		async (email, password, done) => {
			try {
				const user = await authenticateUser({ email, password });

				return done(null, user ?? false);
			} catch (error) {
				return done(error);
			}
		},
	),
);

passport.serializeUser((user, done) => {
	done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
	try {
		const user = await findUserById(id);

		return done(null, user ?? false);
	} catch (error) {
		return done(error);
	}
});

export default passport;