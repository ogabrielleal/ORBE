-- E-mail to the team of the office when a client sends a request. Its own switch, also off until the office turns it on.
BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE portal.mail_settings ALTER COLUMN mode SET DEFAULT 'off';
ALTER TABLE portal.mail_settings ADD COLUMN team_mode text NOT NULL DEFAULT 'off' CHECK(team_mode IN ('off','soon','daily')),
 ADD COLUMN team_updated_at timestamptz NOT NULL DEFAULT now();
COMMIT;
