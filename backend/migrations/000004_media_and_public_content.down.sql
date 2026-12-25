DROP TABLE IF EXISTS facilities;
DROP TABLE IF EXISTS philosophy_sections;

ALTER TABLE students DROP CONSTRAINT IF EXISTS fk_students_avatar_asset;
ALTER TABLE teachers DROP CONSTRAINT IF EXISTS fk_teachers_photo_asset;

DROP TABLE IF EXISTS media_assets;
