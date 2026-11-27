CREATE TABLE "ShareLink" (
	"id" TEXT PRIMARY KEY NOT NULL,
	"token" TEXT NOT NULL,
	"createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
	"expiresAt" DATETIME NOT NULL,
	"ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
	"fileId" TEXT REFERENCES "File"("id") ON DELETE CASCADE ON UPDATE CASCADE,
	"folderId" TEXT REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE,
	CONSTRAINT "ShareLink_target_check" CHECK (("fileId" IS NOT NULL) <> ("folderId" IS NOT NULL))
);
CREATE UNIQUE INDEX "ShareLink_token_key" ON "ShareLink"("token");
CREATE UNIQUE INDEX "ShareLink_fileId_key" ON "ShareLink"("fileId");
CREATE UNIQUE INDEX "ShareLink_folderId_key" ON "ShareLink"("folderId");
CREATE INDEX "ShareLink_ownerId_idx" ON "ShareLink"("ownerId");
