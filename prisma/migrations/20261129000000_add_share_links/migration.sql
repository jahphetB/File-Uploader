CREATE TABLE "ShareLink" (
	"id" UUID NOT NULL,
	"token" TEXT NOT NULL,
	"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
	"expiresAt" TIMESTAMP(3) NOT NULL,
	"ownerId" UUID NOT NULL,
	"fileId" UUID,
	"folderId" UUID,
	CONSTRAINT "ShareLink_pkey" PRIMARY KEY ("id"),
	CONSTRAINT "ShareLink_target_check" CHECK (("fileId" IS NOT NULL) <> ("folderId" IS NOT NULL)),
	CONSTRAINT "ShareLink_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
	CONSTRAINT "ShareLink_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "File"("id") ON DELETE CASCADE ON UPDATE CASCADE,
	CONSTRAINT "ShareLink_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ShareLink_token_key" ON "ShareLink"("token");
CREATE UNIQUE INDEX "ShareLink_fileId_key" ON "ShareLink"("fileId");
CREATE UNIQUE INDEX "ShareLink_folderId_key" ON "ShareLink"("folderId");
CREATE INDEX "ShareLink_ownerId_idx" ON "ShareLink"("ownerId");
