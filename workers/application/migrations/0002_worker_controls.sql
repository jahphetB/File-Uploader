CREATE TABLE UploadReservation (
	id TEXT PRIMARY KEY NOT NULL,
	ownerId TEXT NOT NULL REFERENCES User(id) ON DELETE CASCADE,
	bytes INTEGER NOT NULL CHECK(bytes >= 0 AND bytes <= 10000000),
	storageKey TEXT NOT NULL UNIQUE,
	createdAt INTEGER NOT NULL
);
CREATE INDEX UploadReservation_owner ON UploadReservation(ownerId);
CREATE TABLE RateLimit (key TEXT PRIMARY KEY NOT NULL, hits INTEGER NOT NULL, expiresAt INTEGER NOT NULL);
CREATE INDEX RateLimit_expiry ON RateLimit(expiresAt);

CREATE TRIGGER File_owned_folder_insert BEFORE INSERT ON File
WHEN NEW.folderId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Folder WHERE id = NEW.folderId AND ownerId = NEW.ownerId)
BEGIN SELECT RAISE(ABORT, 'Folder not found'); END;
CREATE TRIGGER File_owned_folder_update BEFORE UPDATE OF folderId, ownerId ON File
WHEN NEW.folderId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM Folder WHERE id = NEW.folderId AND ownerId = NEW.ownerId)
BEGIN SELECT RAISE(ABORT, 'Folder not found'); END;
CREATE TRIGGER Folder_name_insert BEFORE INSERT ON Folder
WHEN length(NEW.name) < 1 OR length(NEW.name) > 80
BEGIN SELECT RAISE(ABORT, 'Invalid folder name'); END;
CREATE TRIGGER Folder_name_update BEFORE UPDATE OF name ON Folder
WHEN length(NEW.name) < 1 OR length(NEW.name) > 80
BEGIN SELECT RAISE(ABORT, 'Invalid folder name'); END;
