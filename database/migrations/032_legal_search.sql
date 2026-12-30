-- The text of the law is public. A check per row on its passages repeated the validation of the session thousands of times
-- per search and prevented the use of the text index. Sources and versions keep the check, and writing does not change.
BEGIN;
ALTER POLICY signed_in_reads ON legal.passages USING (true);
COMMIT;
