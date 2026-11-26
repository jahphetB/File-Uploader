import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import {
	folderNameValidators,
	folderIdValidators,
} from "../validators/folderValidators.js";
import {
	showFolders,
	submitCreateFolder,
} from "../controllers/folderController.js";
import { requireOwnedFolder } from "../middleware/requireOwnedFolder.js";
import { upload } from "../middleware/uploadMiddleware.js";
import {
	showFiles,
	submitUpload,
	handleUploadError,
} from "../controllers/fileController.js";

const folderRouter = Router();

folderRouter.use(requireAuth);

folderRouter.get("/", showFolders);
folderRouter.post("/", folderNameValidators, submitCreateFolder);
folderRouter.get("/:folderId", folderIdValidators, requireOwnedFolder, showFiles);
folderRouter.post(
	"/:folderId/files",
	folderIdValidators,
	requireOwnedFolder,
	upload.single("file"),
	submitUpload,
);

folderRouter.use(handleUploadError);

export default folderRouter;
