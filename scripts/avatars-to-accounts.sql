-- One-time copy of Potluck's photo avatars (members.avatar holding a data: URL) into the images of the accounts the
-- members belong to (descaps-common 1.5.0). Not run by anything: run it by hand, once, after migration 0003, on
-- Potluck's database (see README.md, « Images »):
--
--   npx wrangler d1 execute potluck --remote --file node_modules/descaps-common/scripts/avatars-to-accounts.sql
--
-- - A member belongs to an account as membership.ts says: by a confirmed address, or by an old personal-link tie
--   (members.account_id) for a member without an email or an account without any address.
-- - Each distinct photo becomes one image of the account, the most recently seen member's first, up to 6 images per
--   account counting those it already has; a photo already among its images is skipped, so running it twice adds
--   nothing. Emoji avatars and members without an account are left as they are.
-- - An account without a default image gets the photo of its most recently seen member as its default.
-- - members.avatar is not changed: Potluck still shows it for members without an account image.
-- The photos keep their type (JPEG, PNG or WebP, 128 px as Potluck made them); the server serves any of them.

INSERT INTO account_images (id, account_id, data, created)
SELECT lower(hex(randomblob(12))), x.account_id, x.avatar,
       -- n = 1 (the most recent) gets the earliest time: images are listed oldest first, and it becomes the default.
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || x.n || ' seconds')
FROM (
  SELECT y.account_id, y.avatar, ROW_NUMBER() OVER (PARTITION BY y.account_id ORDER BY y.seen DESC, y.avatar) n
  FROM (
    SELECT a.id account_id, m.avatar, MAX(COALESCE(m.last_seen, m.created)) seen
    FROM members m JOIN accounts a ON a.id = COALESCE(
      (SELECT e.account_id FROM account_emails e WHERE e.email = m.email),
      CASE WHEN m.email IS NULL OR NOT EXISTS (SELECT 1 FROM account_emails e WHERE e.account_id = m.account_id) THEN m.account_id END)
    WHERE m.avatar LIKE 'data:image/%;base64,%'
      AND NOT EXISTS (SELECT 1 FROM account_images i WHERE i.account_id = a.id AND i.data = m.avatar)
    GROUP BY a.id, m.avatar
  ) y
) x
WHERE x.n <= 6 - (SELECT COUNT(*) FROM account_images i WHERE i.account_id = x.account_id);

UPDATE accounts SET image_id = (SELECT i.id FROM account_images i WHERE i.account_id = accounts.id ORDER BY i.created, i.id LIMIT 1)
WHERE (image_id IS NULL OR image_id NOT IN (SELECT id FROM account_images WHERE account_id = accounts.id))
  AND EXISTS (SELECT 1 FROM account_images i WHERE i.account_id = accounts.id);
