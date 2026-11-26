CREATE TYPE "StorageProvider" AS ENUM ('LOCAL', 'SUPABASE');

ALTER TABLE "File"
	ADD COLUMN "storageProvider" "StorageProvider" NOT NULL DEFAULT 'LOCAL',
	ADD COLUMN "storageBucket" TEXT,
	ADD COLUMN "storageUrl" TEXT;

ALTER TABLE "File" ADD CONSTRAINT "File_storage_location_check" CHECK (
	("storageProvider" = 'LOCAL' AND "storageBucket" IS NULL AND "storageUrl" IS NULL)
	OR
	("storageProvider" = 'SUPABASE' AND "storageBucket" IS NOT NULL AND "storageUrl" IS NOT NULL)
);
