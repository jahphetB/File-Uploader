import { defineConfig } from "prisma/config";

export default defineConfig({
	schema: "prisma/d1/schema.prisma",
	datasource: { url: "file:./cloud-storage.db" },
});
