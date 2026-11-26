ALTER TABLE "File" ADD COLUMN "folderId" UUID;

CREATE INDEX "File_ownerId_folderId_createdAt_idx" ON "File"("ownerId", "folderId", "createdAt");

ALTER TABLE "File" ADD CONSTRAINT "File_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "Folder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
