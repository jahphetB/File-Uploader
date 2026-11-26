import { param } from "express-validator";

export const fileIdValidators = [param("fileId").isUUID().withMessage("File not found.")];
