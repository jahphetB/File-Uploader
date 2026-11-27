import { body } from "express-validator";

export const shareValidators = [body("days").isString().bail().isIn(["1", "7", "30"]).withMessage("Choose 1, 7 or 30 days.")];
