-- ===========================================================
-- Tests for 004_scraped_offers.sql
-- ===========================================================
-- DISPOSABLE LOCAL DATABASE ONLY. Never run against a Supabase project.
--
-- Setup: create a disposable database, then apply in order
--   supabase/tests/stub_auth.sql
--   supabase/migrations/001_initial_schema.sql
--   (grants, see stub_auth.sql)
--   supabase/migrations/002_auth_approval.sql
--   supabase/migrations/003_durable_scraping_jobs.sql
--   supabase/migrations/004_scraped_offers.sql
--   this file
--
-- Expected: a run of PASS notices and ALL OFFER CHECKS COMPLETED.
--
-- The claim these tests exist to defend: a run that cannot read a price
-- leaves the last good price alone. Everything else here is scaffolding for
-- that one assertion.

\set ON_ERROR_STOP 1

CREATE OR REPLACE FUNCTION pg_temp.expect_denied(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL (not denied): %', label;
EXCEPTION
  WHEN insufficient_privilege THEN RAISE NOTICE 'PASS denied: %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_error(stmt text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'FAIL (no error): %', label;
EXCEPTION
  WHEN insufficient_privilege THEN RAISE EXCEPTION 'FAIL (denied, expected a different error): %', label;
  WHEN others THEN RAISE NOTICE 'PASS rejected: %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_eq(q text, want text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  EXECUTE q INTO got;
  IF got IS DISTINCT FROM want THEN
    RAISE EXCEPTION 'FAIL %: got % want %', label, COALESCE(got, 'NULL'), COALESCE(want, 'NULL');
  END IF;
  RAISE NOTICE 'PASS %: %', label, COALESCE(got, 'NULL');
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_true(q text, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got boolean;
BEGIN
  EXECUTE q INTO got;
  IF got IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL %: expression was not true', label;
  END IF;
  RAISE NOTICE 'PASS %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.act_as(p_sub text, p_role text DEFAULT 'authenticated')
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_sub, false);
  PERFORM set_config('request.jwt.claim.role', p_role, false);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.act_as_server() RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', '', false);
  PERFORM set_config('request.jwt.claim.role', '', false);
END $$;

-- ===========================================================
-- Fixtures
-- ===========================================================

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
 ('00000000-0000-0000-0000-0000000000c1', 'offeradmin@test.invalid', NOW()),
 ('00000000-0000-0000-0000-0000000000c2', 'offeruser@test.invalid', NOW()),
 ('00000000-0000-0000-0000-0000000000c3', 'offerpending@test.invalid', NOW());

UPDATE profiles SET role = 'admin', approval_status = 'approved', approved_at = NOW()
WHERE id = '00000000-0000-0000-0000-0000000000c1';
UPDATE profiles SET approval_status = 'approved' WHERE id = '00000000-0000-0000-0000-0000000000c2';
-- …c3 stays pending.

INSERT INTO product_sources (id, name, base_url, adapter_type, is_enabled, scrape_frequency_hours)
VALUES ('00000000-0000-0000-0000-0000000000d1', 'Offer Market', 'https://offers.example.bh', 'playwright', true, 6);

-- A job, claimed, so the worker may write results.
SELECT pg_temp.act_as_server();
SELECT public.request_scrape('00000000-0000-0000-0000-0000000000d1', 'scheduled') AS job_id \gset
SELECT (public.claim_scraping_job('worker-1', 300)).id AS claimed_id \gset

SELECT pg_temp.expect_eq(
  format($q$SELECT %L::text$q$, :'claimed_id'),
  :'job_id',
  'the worker claimed the job that was queued');

-- ===========================================================
-- Authorization: only the worker holding the job may write
-- ===========================================================

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
SELECT pg_temp.expect_denied(
  format($q$SELECT public.record_scrape_observations(%L, 'worker-1', '[]'::jsonb)$q$, :'job_id'),
  'an approved admin may not record observations');
SELECT pg_temp.expect_denied(
  format($q$SELECT public.record_scrape_rejections(%L, 'worker-1', '[]'::jsonb)$q$, :'job_id'),
  'an approved admin may not record rejections');
SELECT pg_temp.expect_denied(
  $q$INSERT INTO scraped_offers (source_id, source_key, product_url, name, store, region)
     VALUES ('00000000-0000-0000-0000-0000000000d1', 'x', 'https://offers.example.bh/x', 'X', 's', 'r')$q$,
  'an admin may not insert an offer directly');
-- The UPDATE and DELETE denials are checked after the first run, below:
-- with no rows yet, a statement that matches nothing is a no-op rather than
-- a refusal, and would prove nothing.
RESET ROLE;

SELECT pg_temp.act_as_server();
SELECT pg_temp.expect_denied(
  format($q$SELECT public.record_scrape_observations(%L, 'worker-2', '[]'::jsonb)$q$, :'job_id'),
  'another worker may not write to a job it does not hold');

-- ===========================================================
-- Rows the worker must never be able to write
-- ===========================================================

SELECT pg_temp.expect_error(
  format($q$SELECT public.record_scrape_observations(%L, 'worker-1',
    '[{"source_key":"k","product_url":"https://offers.example.bh/k","name":"Milk"}]'::jsonb)$q$, :'job_id'),
  'an observation with no price at all');
SELECT pg_temp.expect_error(
  format($q$SELECT public.record_scrape_observations(%L, 'worker-1',
    '[{"source_key":"k","product_url":"https://offers.example.bh/k","name":"Milk","price_fils":0}]'::jsonb)$q$, :'job_id'),
  'a zero price');
SELECT pg_temp.expect_error(
  format($q$SELECT public.record_scrape_observations(%L, 'worker-1',
    '[{"source_key":"k","product_url":"https://offers.example.bh/k","name":"Milk","price_fils":-5}]'::jsonb)$q$, :'job_id'),
  'a negative price');
SELECT pg_temp.expect_error(
  format($q$SELECT public.record_scrape_observations(%L, 'worker-1',
    '[{"source_key":"k","product_url":"https://offers.example.bh/k","name":"Milk","price_fils":650,"currency":"SAR"}]'::jsonb)$q$, :'job_id'),
  'a price in another currency');
SELECT pg_temp.expect_error(
  format($q$SELECT public.record_scrape_observations(%L, 'worker-1',
    '[{"source_key":"","product_url":"https://offers.example.bh/k","name":"Milk","price_fils":650}]'::jsonb)$q$, :'job_id'),
  'an observation with no identity key');
SELECT pg_temp.expect_error(
  format($q$SELECT public.record_scrape_observations(%L, 'worker-1', '{"not":"an array"}'::jsonb)$q$, :'job_id'),
  'observations that are not an array');

-- ===========================================================
-- A first good run
-- ===========================================================

SELECT public.record_scrape_observations(
  :'job_id', 'worker-1',
  $j$[
    {"source_key":"/p/milk?size=1L","product_url":"https://offers.example.bh/p/milk?size=1L",
     "variant_key":"size=1L","name":"Fresh Milk","name_ar":"حليب طازج","price_fils":650,
     "raw_price_text":"BHD 0.650","store":"Offer Market","region":"Manama","unit":"L",
     "availability":"in_stock","image_url":"https://offers.example.bh/i/milk.png"},
    {"source_key":"/p/milk?size=2L","product_url":"https://offers.example.bh/p/milk?size=2L",
     "variant_key":"size=2L","name":"Fresh Milk 2L","price_fils":1150,
     "raw_price_text":"BHD 1.150","store":"Offer Market","region":"Manama","unit":"L",
     "availability":"in_stock"},
    {"source_key":"/p/saffron","product_url":"https://offers.example.bh/p/saffron",
     "name":"Saffron","price_fils":12345,"raw_price_text":"١٢٫٣٤٥ د.ب",
     "store":"Offer Market","region":"Manama","availability":"limited"}
  ]$j$::jsonb) AS first_run \gset

SELECT pg_temp.expect_eq(
  format($q$SELECT (%L::jsonb)->>'added'$q$, :'first_run'), '3', 'the first run added three offers');
SELECT pg_temp.expect_eq(
  format($q$SELECT (%L::jsonb)->>'updated'$q$, :'first_run'), '0', 'and updated none');

SELECT pg_temp.expect_eq(
  $q$SELECT price_fils::text FROM scraped_offers WHERE source_key = '/p/milk?size=1L'$q$,
  '650', 'BHD 0.650 is stored as 650 fils, not 650 dinars and not 0');
SELECT pg_temp.expect_eq(
  $q$SELECT price_fils::text FROM scraped_offers WHERE source_key = '/p/saffron'$q$,
  '12345', 'the Arabic-numeral price survived as 12345 fils');

-- The whole point of keying on source_key: two sizes stay two offers.
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offers WHERE name LIKE 'Fresh Milk%'$q$,
  '2', 'two variants of one product are two offers');
SELECT pg_temp.expect_true(
  $q$SELECT (SELECT price_fils FROM scraped_offers WHERE source_key = '/p/milk?size=1L')
          <> (SELECT price_fils FROM scraped_offers WHERE source_key = '/p/milk?size=2L')$q$,
  'and they kept their own prices');

SELECT pg_temp.expect_eq(
  $q$SELECT raw_price_text FROM scraped_offers WHERE source_key = '/p/milk?size=1L'$q$,
  'BHD 0.650', 'the page''s own words are kept for auditing');
SELECT pg_temp.expect_eq(
  $q$SELECT freshness FROM scraped_offers WHERE source_key = '/p/saffron'$q$,
  'fresh', 'a just-read offer is fresh');
SELECT pg_temp.expect_true(
  $q$SELECT price_confirmed_at IS NOT NULL FROM scraped_offers WHERE source_key = '/p/saffron'$q$,
  'and carries the time its price was confirmed');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offer_prices$q$,
  '3', 'the first price of each offer is in history');

-- Now that rows exist, a direct write has something to be refused on. RLS
-- grants no UPDATE or DELETE policy, so these are refused outright rather
-- than silently matching nothing.
SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
SELECT pg_temp.expect_denied(
  $q$UPDATE scraped_offers SET price_fils = 1 WHERE source_key = '/p/saffron'$q$,
  'an admin may not rewrite a stored price directly');
SELECT pg_temp.expect_denied(
  $q$DELETE FROM scraped_offers WHERE source_key = '/p/saffron'$q$,
  'an admin may not delete an offer directly');
SELECT pg_temp.expect_denied(
  $q$INSERT INTO scraped_offer_prices (offer_id, price_fils, availability)
     SELECT id, 1, 'in_stock' FROM scraped_offers WHERE source_key = '/p/saffron'$q$,
  'nor forge a price-history row');
RESET ROLE;
SELECT pg_temp.act_as_server();

-- ===========================================================
-- A second run: the price moves, one offer vanishes
-- ===========================================================

SELECT public.finish_scraping_job(:'job_id', 'worker-1', 'completed', 3, 3, 0, 0);
SELECT pg_temp.act_as_server();
UPDATE scraping_jobs SET due_at = NOW() WHERE id = :'job_id';
SELECT public.request_scrape('00000000-0000-0000-0000-0000000000d1', 'manual') AS job2 \gset
SELECT (public.claim_scraping_job('worker-1', 300)).id AS claimed2 \gset

SELECT public.record_scrape_observations(
  :'job2', 'worker-1',
  $j$[
    {"source_key":"/p/milk?size=1L","product_url":"https://offers.example.bh/p/milk?size=1L",
     "variant_key":"size=1L","name":"Fresh Milk","price_fils":700,"raw_price_text":"BHD 0.700",
     "store":"Offer Market","region":"Manama","availability":"in_stock"},
    {"source_key":"/p/milk?size=2L","product_url":"https://offers.example.bh/p/milk?size=2L",
     "variant_key":"size=2L","name":"Fresh Milk 2L","price_fils":1150,"raw_price_text":"BHD 1.150",
     "store":"Offer Market","region":"Manama","availability":"in_stock"}
  ]$j$::jsonb) AS second_run \gset

SELECT pg_temp.expect_eq(
  format($q$SELECT (%L::jsonb)->>'added'$q$, :'second_run'), '0', 'the second run added nothing new');
SELECT pg_temp.expect_eq(
  format($q$SELECT (%L::jsonb)->>'updated'$q$, :'second_run'), '2', 'and updated the two it saw');
SELECT pg_temp.expect_eq(
  format($q$SELECT (%L::jsonb)->>'stale'$q$, :'second_run'), '1', 'and marked the one it did not see stale');

SELECT pg_temp.expect_eq(
  $q$SELECT price_fils::text FROM scraped_offers WHERE source_key = '/p/milk?size=1L'$q$,
  '700', 'the changed price was taken');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offer_prices
     WHERE offer_id = (SELECT id FROM scraped_offers WHERE source_key = '/p/milk?size=1L')$q$,
  '2', 'and recorded in history');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offer_prices
     WHERE offer_id = (SELECT id FROM scraped_offers WHERE source_key = '/p/milk?size=2L')$q$,
  '1', 'an unchanged price writes no new history row');

-- THE CENTRAL CLAIM: the vanished offer keeps its price.
SELECT pg_temp.expect_eq(
  $q$SELECT freshness FROM scraped_offers WHERE source_key = '/p/saffron'$q$,
  'stale', 'an offer this run did not see went stale');
SELECT pg_temp.expect_eq(
  $q$SELECT price_fils::text FROM scraped_offers WHERE source_key = '/p/saffron'$q$,
  '12345', 'and kept its last good price rather than losing it');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offers$q$,
  '3', 'nothing was deleted');

-- An optional field absent from this run did not erase the earlier value.
SELECT pg_temp.expect_eq(
  $q$SELECT name_ar FROM scraped_offers WHERE source_key = '/p/milk?size=1L'$q$,
  'حليب طازج', 'an Arabic name read once is not erased by a run that omits it');
SELECT pg_temp.expect_eq(
  $q$SELECT image_url FROM scraped_offers WHERE source_key = '/p/milk?size=1L'$q$,
  'https://offers.example.bh/i/milk.png', 'nor is an image');

-- ===========================================================
-- A failed read: still no lost price
-- ===========================================================

SELECT pg_temp.expect_eq(
  format($q$SELECT public.record_scrape_rejections(%L, 'worker-1',
    '[{"source_key":"/p/milk?size=2L","reason":"bad-price: BHD 1.150 - 2.000"},
      {"source_key":"/p/never-seen","reason":"bad-price"}]'::jsonb)::text$q$, :'job2'),
  '1', 'a rejection marks the offer it knows and ignores the one it does not');

SELECT pg_temp.expect_eq(
  $q$SELECT freshness FROM scraped_offers WHERE source_key = '/p/milk?size=2L'$q$,
  'failed', 'the unreadable offer is marked failed');
SELECT pg_temp.expect_eq(
  $q$SELECT price_fils::text FROM scraped_offers WHERE source_key = '/p/milk?size=2L'$q$,
  '1150', 'and KEPT its last good price');
SELECT pg_temp.expect_eq(
  $q$SELECT last_failure_reason FROM scraped_offers WHERE source_key = '/p/milk?size=2L'$q$,
  'bad-price: BHD 1.150 - 2.000', 'with the reason recorded');
SELECT pg_temp.expect_eq(
  $q$SELECT consecutive_failures::text FROM scraped_offers WHERE source_key = '/p/milk?size=2L'$q$,
  '1', 'and a failure count');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offers WHERE source_key = '/p/never-seen'$q$,
  '0', 'a rejected row never seen before is not invented');

-- A later good read clears the failure.
SELECT public.record_scrape_observations(
  :'job2', 'worker-1',
  $j$[{"source_key":"/p/milk?size=2L","product_url":"https://offers.example.bh/p/milk?size=2L",
      "variant_key":"size=2L","name":"Fresh Milk 2L","price_fils":1200,"raw_price_text":"BHD 1.200",
      "store":"Offer Market","region":"Manama","availability":"in_stock"}]$j$::jsonb,
  false);

SELECT pg_temp.expect_eq(
  $q$SELECT freshness FROM scraped_offers WHERE source_key = '/p/milk?size=2L'$q$,
  'fresh', 'a good read clears the failure');
SELECT pg_temp.expect_eq(
  $q$SELECT consecutive_failures::text FROM scraped_offers WHERE source_key = '/p/milk?size=2L'$q$,
  '0', 'and resets the failure count');
SELECT pg_temp.expect_true(
  $q$SELECT last_failure_reason IS NULL FROM scraped_offers WHERE source_key = '/p/milk?size=2L'$q$,
  'and clears the reason');

-- p_complete = false must NOT have marked the other offers stale.
SELECT pg_temp.expect_eq(
  $q$SELECT freshness FROM scraped_offers WHERE source_key = '/p/milk?size=1L'$q$,
  'fresh', 'a partial batch does not age the offers it left out');

-- ===========================================================
-- Reading: approval decides
-- ===========================================================

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000c2');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offers$q$, '3',
  'an approved user reads prices');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offer_prices$q$, '5',
  'and price history: three first prices plus two changes');

SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offers$q$, '0',
  'a pending user reads no prices');

SELECT pg_temp.act_as('', 'anon');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offers$q$, '0',
  'and neither does an anonymous caller');
RESET ROLE;

-- ===========================================================
-- Source removal preserves history
-- ===========================================================

SELECT pg_temp.act_as_server();
SELECT public.finish_scraping_job(:'job2', 'worker-1', 'completed', 3, 0, 3, 0);

SET ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
SELECT public.admin_remove_source('00000000-0000-0000-0000-0000000000d1');
RESET ROLE;
SELECT pg_temp.act_as_server();

SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offers$q$, '3',
  'removing a source keeps the prices it gathered');
SELECT pg_temp.expect_eq(
  $q$SELECT COUNT(*)::text FROM scraped_offer_prices$q$, '5',
  'and their history');

DO $$ BEGIN RAISE NOTICE 'ALL OFFER CHECKS COMPLETED'; END $$;
