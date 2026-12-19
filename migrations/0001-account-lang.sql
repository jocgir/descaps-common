-- descaps-common 1.2.0: the language a person chose, on their account. For a database created before it
-- (schema.sql has it for new ones). Run once on Potluck's database.
ALTER TABLE accounts ADD COLUMN lang TEXT;
