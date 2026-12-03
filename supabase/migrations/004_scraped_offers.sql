-- ===========================================================
-- 004: What the scraper actually observed
-- ===========================================================
--
-- Migration 003 made the WORK durable. This makes the RESULTS durable.
--
-- Why a new table rather than columns on source_products:
--
--  * source_products.current_price is NUMERIC(10,3) dinars and requires a
--    product_id, so every row must already be matched to a catalogue
--    product. The scraper does not know that match. It knows what one page
--    of one store said. Forcing a catalogue match at write time would mean
--    either inventing products or discarding observations.
--  * Money here is integer fils, the unit src/lib/money.ts parses to. A
--    NUMERIC column would invite summing dinars as floats somewhere later.
--  * source_products rows and their price_history are existing data. This
--    migration does not touch them.
--
-- So scraped_offers is the scraper's own landing table: one row per
-- (source, source_key), where source_key comes from sourceProductKey() in
-- src/lib/scraper/identity.ts and keeps variants apart. product_id is
-- nullable and filled in later by catalogue matching, which is a separate
-- concern from extraction.
--
-- The rule the whole table is built around: AN OBSERVATION NEVER DESTROYS A
-- GOOD PRICE. A row whose price could not be read keeps the last price it
-- had and is marked stale or failed. Nothing in here writes a guessed,
-- zero, or placeholder price, and nothing deletes a row because one run
-- missed it.

-- ===========================================================
-- 1. The offers table
-- ===========================================================

CREATE TABLE IF NOT EXISTS public.scraped_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES public.product_sources(id) ON DELETE CASCADE,

  -- Identity, from src/lib/scraper/identity.ts. source_key already folds in
  -- the variant, so two sizes of the same item are two rows.
  source_key TEXT NOT NULL,
  product_url TEXT NOT NULL,
  variant_key TEXT NOT NULL DEFAULT '',

  -- Catalogue match, when one is known. SET NULL rather than CASCADE: losing
  -- a catalogue product must not throw away the store's price history.
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,

  name TEXT NOT NULL,
  name_ar TEXT,
  image_url TEXT,
  unit TEXT,
  pack_size TEXT,
  store TEXT NOT NULL,
  region TEXT NOT NULL,
  availability TEXT NOT NULL DEFAULT 'unknown'
    CHECK (availability IN ('in_stock', 'out_of_stock', 'limited', 'unknown')),

  -- Money. Integer fils, 1 BHD = 1000 fils. NULL only before the first
  -- readable price ever arrives; after that it is never cleared.
  price_fils BIGINT CHECK (price_fils IS NULL OR (price_fils > 0 AND price_fils <= 1000000000)),
  currency TEXT NOT NULL DEFAULT 'BHD' CHECK (currency = 'BHD'),
  -- The page's own words for the price, kept so a disputed figure can be
  -- audited against what the store actually displayed.
  raw_price_text TEXT,

  -- Freshness. 'fresh' means the last run read this price. 'stale' means the
  -- run did not see the row at all. 'failed' means the run saw it and could
  -- not use it. In every case price_fils is the last good price.
  freshness TEXT NOT NULL DEFAULT 'fresh' CHECK (freshness IN ('fresh', 'stale', 'failed')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  last_failure_reason TEXT,
  last_failure_at TIMESTAMPTZ,

  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  /** When the row was last observed at all, readable price or not. */
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  /** When price_fils was last confirmed. This is the figure's real age. */
  price_confirmed_at TIMESTAMPTZ,
  /** The extractedAt the worker reported, as recorded by the browser. */
  extracted_at TIMESTAMPTZ,
  /** The job that last wrote this row, for tracing a figure to its run. */
  last_job_id UUID REFERENCES public.scraping_jobs(id) ON DELETE SET NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (source_id, source_key)
);

CREATE INDEX IF NOT EXISTS idx_scraped_offers_source ON public.scraped_offers(source_id);
CREATE INDEX IF NOT EXISTS idx_scraped_offers_product ON public.scraped_offers(product_id)
  WHERE product_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_scraped_offers_freshness ON public.scraped_offers(source_id, freshness);
CREATE INDEX IF NOT EXISTS idx_scraped_offers_price ON public.scraped_offers(price_fils)
  WHERE price_fils IS NOT NULL AND freshness = 'fresh';
CREATE INDEX IF NOT EXISTS idx_scraped_offers_seen ON public.scraped_offers(last_seen_at DESC);

-- ===========================================================
-- 2. Price history, in fils
-- ===========================================================
--
-- One row per observed CHANGE, not per run. A daily scrape of a stable price
-- should not write a row a day forever.

CREATE TABLE IF NOT EXISTS public.scraped_offer_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id UUID NOT NULL REFERENCES public.scraped_offers(id) ON DELETE CASCADE,
  price_fils BIGINT NOT NULL CHECK (price_fils > 0),
  currency TEXT NOT NULL DEFAULT 'BHD' CHECK (currency = 'BHD'),
  availability TEXT NOT NULL,
  raw_price_text TEXT,
  job_id UUID REFERENCES public.scraping_jobs(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scraped_offer_prices_offer
  ON public.scraped_offer_prices(offer_id, recorded_at DESC);

-- ===========================================================
-- 3. Recording a run's observations
-- ===========================================================

/**
 * Writes one run's readable products, as the worker that holds the job.
 *
 * p_rows is a JSON array; each element carries the fields of an
 * ExtractedProduct from worker/src/extract.ts, with the price already in
 * fils. A row without a positive integer price_fils is refused outright:
 * parsing is the worker's job and a bad figure must never reach a column.
 *
 * Returns the counts the caller passes on to finish_scraping_job.
 *
 * What it deliberately does NOT do: delete anything, or write over a good
 * price with a null. An offer this run did not see keeps its price and
 * becomes 'stale'.
 */
CREATE OR REPLACE FUNCTION public.record_scrape_observations(
  p_job_id UUID,
  p_worker TEXT,
  p_rows JSONB,
  /** True when p_rows is the run's COMPLETE set, so absences mean stale. */
  p_complete BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job public.scraping_jobs;
  v_row JSONB;
  v_offer_id UUID;
  v_availability TEXT;
  v_raw_price TEXT;
  v_price BIGINT;
  v_inserted BOOLEAN;
  v_added INTEGER := 0;
  v_updated INTEGER := 0;
  v_stale INTEGER := 0;
BEGIN
  IF NOT public.is_privileged_server_session() THEN
    RAISE EXCEPTION 'Only the worker may record scrape results' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Observations must be a JSON array' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job FROM public.scraping_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job not found' USING ERRCODE = '23503';
  END IF;
  -- Results are only accepted from the worker currently holding the job.
  -- A worker whose lease was reclaimed must not still be writing prices.
  IF v_job.locked_by IS DISTINCT FROM p_worker OR v_job.status <> 'running' THEN
    RAISE EXCEPTION 'Job is not held by this worker' USING ERRCODE = '42501';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows)
  LOOP
    v_price := NULLIF(v_row->>'price_fils', '')::BIGINT;

    IF v_price IS NULL OR v_price <= 0 THEN
      RAISE EXCEPTION 'Observation for % carries no usable price in fils', v_row->>'source_key'
        USING ERRCODE = '22023';
    END IF;
    IF COALESCE(v_row->>'currency', 'BHD') <> 'BHD' THEN
      RAISE EXCEPTION 'Observation for % is not in BHD', v_row->>'source_key'
        USING ERRCODE = '22023';
    END IF;
    IF COALESCE(v_row->>'source_key', '') = '' OR COALESCE(v_row->>'product_url', '') = ''
       OR COALESCE(v_row->>'name', '') = '' THEN
      RAISE EXCEPTION 'Observation is missing identity' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.scraped_offers AS o (
      source_id, source_key, product_url, variant_key, name, name_ar, image_url,
      unit, pack_size, store, region, availability, price_fils, raw_price_text,
      freshness, consecutive_failures, last_seen_at, price_confirmed_at,
      extracted_at, last_job_id, updated_at
    )
    VALUES (
      v_job.source_id,
      v_row->>'source_key',
      v_row->>'product_url',
      COALESCE(v_row->>'variant_key', ''),
      v_row->>'name',
      v_row->>'name_ar',
      v_row->>'image_url',
      v_row->>'unit',
      v_row->>'pack_size',
      COALESCE(NULLIF(v_row->>'store', ''), 'unknown'),
      COALESCE(NULLIF(v_row->>'region', ''), 'unknown'),
      COALESCE(NULLIF(v_row->>'availability', ''), 'unknown'),
      v_price,
      v_row->>'raw_price_text',
      'fresh',
      0,
      NOW(),
      NOW(),
      NULLIF(v_row->>'extracted_at', '')::TIMESTAMPTZ,
      p_job_id,
      NOW()
    )
    ON CONFLICT (source_id, source_key) DO UPDATE
    SET product_url = EXCLUDED.product_url,
        variant_key = EXCLUDED.variant_key,
        name = EXCLUDED.name,
        -- An absent optional field in one run does not erase what an earlier
        -- run read. Only a non-empty value replaces a stored one.
        name_ar = COALESCE(EXCLUDED.name_ar, o.name_ar),
        image_url = COALESCE(EXCLUDED.image_url, o.image_url),
        unit = COALESCE(EXCLUDED.unit, o.unit),
        pack_size = COALESCE(EXCLUDED.pack_size, o.pack_size),
        store = EXCLUDED.store,
        region = EXCLUDED.region,
        availability = EXCLUDED.availability,
        price_fils = EXCLUDED.price_fils,
        raw_price_text = EXCLUDED.raw_price_text,
        freshness = 'fresh',
        consecutive_failures = 0,
        last_failure_reason = NULL,
        last_failure_at = NULL,
        last_seen_at = NOW(),
        price_confirmed_at = NOW(),
        extracted_at = EXCLUDED.extracted_at,
        last_job_id = p_job_id,
        updated_at = NOW()
    -- xmax is zero only on a row this statement inserted, so this
    -- distinguishes a new offer from an updated one without a second query.
    RETURNING o.id, o.availability, o.raw_price_text, (o.xmax = 0)
      INTO v_offer_id, v_availability, v_raw_price, v_inserted;

    IF v_inserted THEN
      v_added := v_added + 1;
    ELSE
      v_updated := v_updated + 1;
    END IF;

    -- History only on a change, including the first price ever seen.
    IF NOT EXISTS (
      SELECT 1 FROM public.scraped_offer_prices
      WHERE offer_id = v_offer_id
        AND price_fils = v_price
        AND recorded_at = (
          SELECT MAX(recorded_at) FROM public.scraped_offer_prices WHERE offer_id = v_offer_id
        )
    ) THEN
      INSERT INTO public.scraped_offer_prices
        (offer_id, price_fils, availability, raw_price_text, job_id)
      VALUES (v_offer_id, v_price, v_availability, v_raw_price, p_job_id);
    END IF;
  END LOOP;

  -- Anything this source had that this run did not see goes stale, keeping
  -- its price. This is the branch that must never become a DELETE.
  --
  -- The test is the job id, not a timestamp. NOW() is the transaction's start
  -- time, so it is EARLIER than any clock reading taken inside this function:
  -- a timestamp comparison marks the rows this very call just wrote as
  -- unseen. Rows this job touched carry its id; everything else did not
  -- appear in the run.
  IF p_complete THEN
    UPDATE public.scraped_offers
    SET freshness = 'stale', updated_at = NOW()
    WHERE source_id = v_job.source_id
      AND last_job_id IS DISTINCT FROM p_job_id
      AND freshness <> 'stale';
    GET DIAGNOSTICS v_stale = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'added', v_added,
    'updated', v_updated,
    'stale', v_stale,
    'total', v_added + v_updated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_scrape_observations(UUID, TEXT, JSONB, BOOLEAN)
  FROM PUBLIC, anon, authenticated;

/**
 * Records that known offers were seen but could not be used.
 *
 * p_rows is a JSON array of {source_key, reason}. Each named offer keeps its
 * price and is marked 'failed' with the reason, so a screen can say "this
 * figure is from Tuesday and today's read failed" instead of showing nothing
 * or showing a guess.
 *
 * A rejected row the source has never recorded is ignored rather than
 * created: there is no price to preserve and an offer with no price is not
 * worth a row.
 */
CREATE OR REPLACE FUNCTION public.record_scrape_rejections(
  p_job_id UUID,
  p_worker TEXT,
  p_rows JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job public.scraping_jobs;
  v_marked INTEGER := 0;
BEGIN
  IF NOT public.is_privileged_server_session() THEN
    RAISE EXCEPTION 'Only the worker may record scrape results' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Rejections must be a JSON array' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_job FROM public.scraping_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Job not found' USING ERRCODE = '23503';
  END IF;
  IF v_job.locked_by IS DISTINCT FROM p_worker OR v_job.status <> 'running' THEN
    RAISE EXCEPTION 'Job is not held by this worker' USING ERRCODE = '42501';
  END IF;

  WITH marked AS (
    UPDATE public.scraped_offers o
    SET freshness = 'failed',
        consecutive_failures = o.consecutive_failures + 1,
        last_failure_reason = r.reason,
        last_failure_at = NOW(),
        last_seen_at = NOW(),
        last_job_id = p_job_id,
        updated_at = NOW()
    FROM (
      SELECT e->>'source_key' AS source_key, e->>'reason' AS reason
      FROM jsonb_array_elements(p_rows) e
      WHERE COALESCE(e->>'source_key', '') <> ''
    ) r
    WHERE o.source_id = v_job.source_id
      AND o.source_key = r.source_key
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_marked FROM marked;

  RETURN v_marked;
END;
$$;

REVOKE ALL ON FUNCTION public.record_scrape_rejections(UUID, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;

-- ===========================================================
-- 4. Who may read this
-- ===========================================================

ALTER TABLE public.scraped_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scraped_offer_prices ENABLE ROW LEVEL SECURITY;

-- Two layers, because they fail differently.
--
-- The grants are the hard layer: a client role may SELECT and nothing else,
-- so a stray write is an outright error. RLS alone would not do this. With
-- no UPDATE policy an UPDATE does not raise; it matches no rows and returns
-- quietly, which protects the data but hides the mistake. Revoking the
-- privilege makes the mistake loud.
REVOKE ALL ON public.scraped_offers FROM authenticated, anon;
REVOKE ALL ON public.scraped_offer_prices FROM authenticated, anon;
GRANT SELECT ON public.scraped_offers TO authenticated, anon;
GRANT SELECT ON public.scraped_offer_prices TO authenticated, anon;

-- RLS is the row layer: of the rows a client may read, approval decides
-- which. There is deliberately no insert, update or delete policy on either
-- table. Every write goes through the functions above, which require the
-- worker's privileged session.
DROP POLICY IF EXISTS "scraped_offers_select_approved" ON public.scraped_offers;
CREATE POLICY "scraped_offers_select_approved"
  ON public.scraped_offers FOR SELECT
  USING (public.current_user_is_approved());

DROP POLICY IF EXISTS "scraped_offer_prices_select_approved" ON public.scraped_offer_prices;
CREATE POLICY "scraped_offer_prices_select_approved"
  ON public.scraped_offer_prices FOR SELECT
  USING (public.current_user_is_approved());

COMMENT ON TABLE public.scraped_offers IS
  'One row per (source, source_key) of what the scraper observed. Money is integer fils. A run that cannot read a price leaves the last good price in place and changes freshness only.';
COMMENT ON COLUMN public.scraped_offers.price_fils IS
  'Last confirmed price in fils (1 BHD = 1000 fils). Never overwritten with a guess or a null once set.';
COMMENT ON COLUMN public.scraped_offers.price_confirmed_at IS
  'When price_fils was last read from the page. The real age of the figure, unlike last_seen_at.';
