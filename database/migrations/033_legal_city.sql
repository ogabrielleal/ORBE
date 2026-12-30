-- The law of a city only answers a question that names that city.
BEGIN;
ALTER TABLE legal.sources ADD COLUMN city text CHECK(city IS NULL OR (length(city) BETWEEN 2 AND 80 AND jurisdiction<>'BR'));
UPDATE legal.sources SET city='São Paulo' WHERE code='SP-CAPITAL-LEI-13701-2003';
COMMIT;
