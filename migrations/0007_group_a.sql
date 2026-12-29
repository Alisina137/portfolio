-- Materialize category/skill relationship identity per immutable section revision.
-- Composite FK proves a skill belongs to an actual category in the exact same revision.
-- The runtime may insert through the revision trigger; historical mappings cannot be changed.
CREATE TABLE portfolio.section_skill_categories (
  revision_id uuid NOT NULL REFERENCES portfolio.section_revisions(id),
  category_id uuid NOT NULL,
  PRIMARY KEY (revision_id,category_id)
);
CREATE TABLE portfolio.section_skill_memberships (
  revision_id uuid NOT NULL REFERENCES portfolio.section_revisions(id),
  skill_id uuid NOT NULL,
  category_id uuid NOT NULL,
  PRIMARY KEY(revision_id,skill_id),
  FOREIGN KEY(revision_id,category_id) REFERENCES portfolio.section_skill_categories(revision_id,category_id)
);
CREATE FUNCTION portfolio.materialize_skill_revision() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, portfolio AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM portfolio.section_records WHERE id=NEW.record_id AND kind='skills') THEN
    INSERT INTO portfolio.section_skill_categories(revision_id,category_id)
      SELECT NEW.id,(category->>'id')::uuid FROM jsonb_array_elements(NEW.content->'categories') AS category;
    INSERT INTO portfolio.section_skill_memberships(revision_id,skill_id,category_id)
      SELECT NEW.id,(skill->>'id')::uuid,(skill->>'categoryId')::uuid FROM jsonb_array_elements(NEW.content->'skills') AS skill;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER section_skill_revision_fk AFTER INSERT ON portfolio.section_revisions
  FOR EACH ROW EXECUTE FUNCTION portfolio.materialize_skill_revision();
REVOKE ALL ON FUNCTION portfolio.materialize_skill_revision() FROM PUBLIC;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON portfolio.section_skill_categories,portfolio.section_skill_memberships FROM portfolio_runtime;
