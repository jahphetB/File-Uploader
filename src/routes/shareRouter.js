import { Router } from "express";
import { requireShare, requireSharedFile } from "../middleware/requireShare.js";
import { showSharedItem, showSharedFile } from "../controllers/shareController.js";
import { downloadFile, previewFile } from "../controllers/fileController.js";

const shareRouter = Router();
shareRouter.use("/:token", requireShare);
shareRouter.get("/:token", showSharedItem);
shareRouter.get("/:token/download", requireSharedFile, downloadFile);
shareRouter.get("/:token/preview", requireSharedFile, previewFile);
shareRouter.get("/:token/files/:fileId", requireSharedFile, showSharedFile);
shareRouter.get("/:token/files/:fileId/download", requireSharedFile, downloadFile);
shareRouter.get("/:token/files/:fileId/preview", requireSharedFile, previewFile);
export default shareRouter;
