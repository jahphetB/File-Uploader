import { Router } from "express";

const homeRouter = Router();

homeRouter.get("/about", (req, res) => res.render("about", { title: "About Cloud Storage" }));

homeRouter.get("/", (req, res) => {
	res.render("home", {
		title: "Cloud Storage",
	});
});

export default homeRouter;
