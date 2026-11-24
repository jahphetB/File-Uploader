import express from "express";
import { fileURLToPath } from "node:url";
import homeRouter from "./routes/homeRouter.js";

const app = express();

const viewsDirectory = fileURLToPath(new URL("./views/", import.meta.url));
const publicDirectory = fileURLToPath(new URL("../public/", import.meta.url));

app.set("view engine", "ejs");
app.set("views", viewsDirectory);

app.use(express.urlencoded({ extended: false }));
app.use(express.static(publicDirectory));

app.use("/", homeRouter);

export default app;