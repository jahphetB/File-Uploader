import { Router } from "express";
import {
	showRegister,
	submitRegister,
	showLogin,
	submitLogin,
	logout,
} from "../controllers/authController.js";

import {
	registrationValidators,
	loginValidators,
} from "../validators/authValidators.js";

const authRouter = Router();

authRouter.get("/register", showRegister);
authRouter.post("/register", registrationValidators, submitRegister);
authRouter.get("/login", showLogin);
authRouter.post("/login", loginValidators, submitLogin);
authRouter.post("/logout", logout);

export default authRouter;