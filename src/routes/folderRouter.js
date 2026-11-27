import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import {
	folderNameValidators,
	folderIdValidators,
} from "../validators/folderValidators.js";
import {
	showFolders,
	submitCreateFolder,
	showRenameFolder,
	submitRenameFolder,
	submitDeleteFolder,
} from "../controllers/folderController.js";
import { requireOwnedFolder } from "../middleware/requireOwnedFolder.js";
import { showShareSettings, submitShare, submitRevokeShare } from "../controllers/shareController.js";
import { shareValidators } from "../validators/shareValidators.js";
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
folderRouter.get("/:folderId/edit", folderIdValidators, requireOwnedFolder, showRenameFolder);
folderRouter.get("/:folderId/share", folderIdValidators, requireOwnedFolder, showShareSettings);
folderRouter.post("/:folderId/share", folderIdValidators, requireOwnedFolder, shareValidators, submitShare);
folderRouter.post("/:folderId/share/revoke", folderIdValidators, requireOwnedFolder, submitRevokeShare);
folderRouter.post(
	"/:folderId/rename",
	folderIdValidators,
	requireOwnedFolder,
	folderNameValidators,
	submitRenameFolder,
);
folderRouter.post("/:folderId/delete", folderIdValidators, requireOwnedFolder, submitDeleteFolder);
folderRouter.post(
	"/:folderId/files",
	folderIdValidators,
	requireOwnedFolder,
	upload.single("file"),
	submitUpload,
);

folderRouter.use(handleUploadError);

export default folderRouter;
