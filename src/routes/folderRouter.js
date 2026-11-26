import { Router } from "express";
import { requireAuth } from "../middleware/requireAuth.js";
import {
	folderNameValidators,
	folderIdValidators,
} from "../validators/folderValidators.js";
import {
	showFolders,
	submitCreateFolder,
	showFolder,
} from "../controllers/folderController.js";

const folderRouter = Router();

folderRouter.use(requireAuth);

folderRouter.get("/", showFolders);
folderRouter.post("/", folderNameValidators, submitCreateFolder);
folderRouter.get("/:folderId", folderIdValidators, showFolder);

export default folderRouter;