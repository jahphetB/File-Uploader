import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { upload } from "../middleware/uploadMiddleware.js";
import { fileIdValidators } from "../validators/fileValidators.js";
import { requireOwnedFile } from "../middleware/requireOwnedFile.js";
import {
	showFiles,
	showFile,
	downloadFile,
	submitUpload,
	handleUploadError,
} from "../controllers/fileController.js";

const fileRouter = Router();

fileRouter.use(requireAuth);

fileRouter.get("/", showFiles);
fileRouter.get("/:fileId", fileIdValidators, requireOwnedFile, showFile);
fileRouter.get("/:fileId/download", fileIdValidators, requireOwnedFile, downloadFile);
fileRouter.post("/", upload.single("file"), submitUpload);

fileRouter.use(handleUploadError);

export default fileRouter;
