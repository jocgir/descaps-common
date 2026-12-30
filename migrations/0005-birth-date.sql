-- descaps-common 2.16.0: a person's date of birth, optional and private, on their account. For a database created before it
-- (schema.sql has it for new ones). Run once on Potluck's database. It only adds a column, empty for everyone: an app on an
-- older version never reads it, and an app on 2.16.0 works before it is there (« My account » then does not ask for the date).
ALTER TABLE accounts ADD COLUMN birth_date TEXT;
