-- P01-C additional reviewed profile-brand reference and private asset metadata.
ALTER TABLE portfolio.editorial_asset_references DROP CONSTRAINT editorial_asset_references_role_check;
ALTER TABLE portfolio.editorial_asset_references ADD CONSTRAINT editorial_asset_references_role_check CHECK(role IN ('portrait','brand'));
ALTER TABLE portfolio.editorial_assets
 ADD COLUMN classification text NOT NULL DEFAULT 'reviewed_still' CHECK(classification IN ('portrait_photo','concept_illustration','reviewed_still')),
 ADD COLUMN label_fa text NOT NULL DEFAULT '' CHECK(length(label_fa)<=140),
 ADD COLUMN alt_en text NOT NULL DEFAULT '' CHECK(length(alt_en)<=300),
 ADD COLUMN alt_fa text NOT NULL DEFAULT '' CHECK(length(alt_fa)<=300),
 ADD COLUMN caption_en text NOT NULL DEFAULT '' CHECK(length(caption_en)<=600),
 ADD COLUMN caption_fa text NOT NULL DEFAULT '' CHECK(length(caption_fa)<=600);
