import { Router } from "express";

const homeRouter = Router();

homeRouter.get("/", (req, res) => {
	res.render("home", {
		title: "File Uploader",
	});
});

export default homeRouter;