import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import { upload } from "../middleware/uploadMiddleware.js";
import { fileIdValidators } from "../validators/fileValidators.js";
import { requireOwnedFile } from "../middleware/requireOwnedFile.js";
import { showShareSettings, submitShare, submitRevokeShare } from "../controllers/shareController.js";
import { shareValidators } from "../validators/shareValidators.js";
import {
	showFiles,
	showFile,
	downloadFile,
	previewFile,
	submitUpload,
	handleUploadError,
} from "../controllers/fileController.js";

const fileRouter = Router();

fileRouter.use(requireAuth);

fileRouter.get("/", showFiles);
fileRouter.get("/:fileId", fileIdValidators, requireOwnedFile, showFile);
fileRouter.get("/:fileId/download", fileIdValidators, requireOwnedFile, downloadFile);
fileRouter.get("/:fileId/preview", fileIdValidators, requireOwnedFile, previewFile);
fileRouter.get("/:fileId/share", fileIdValidators, requireOwnedFile, showShareSettings);
fileRouter.post("/:fileId/share", fileIdValidators, requireOwnedFile, shareValidators, submitShare);
fileRouter.post("/:fileId/share/revoke", fileIdValidators, requireOwnedFile, submitRevokeShare);
fileRouter.post("/", upload.single("file"), submitUpload);

fileRouter.use(handleUploadError);

export default fileRouter;
