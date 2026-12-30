ALTER TABLE public.events DROP CONSTRAINT events_provider_check;
ALTER TABLE public.events ADD CONSTRAINT events_provider_check
  CHECK (provider = ANY (ARRAY['internal','ticketmaster','seatgeek']));

CREATE OR REPLACE FUNCTION public.upsert_seatgeek_event(_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v public.venues;
  v_name text; v_city text;
  ev public.events;
  ext_id text;
  venue_inserted boolean := false;
  event_inserted boolean := false;
  new_status public.event_status;
BEGIN
  IF _payload IS NULL THEN RAISE EXCEPTION 'payload required'; END IF;
  ext_id := _payload->>'provider_event_id';
  IF ext_id IS NULL OR length(btrim(ext_id)) = 0 THEN
    RAISE EXCEPTION 'provider_event_id required';
  END IF;

  v_name := coalesce(_payload->'venue'->>'name', 'Unknown venue');
  v_city := coalesce(_payload->'venue'->>'city', 'Unknown');
  SELECT * INTO v FROM public.venues
    WHERE lower(name) = lower(v_name) AND lower(city) = lower(v_city) LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO public.venues (name, city, state, country, address, postal_code, latitude, longitude, timezone)
    VALUES (v_name, v_city, _payload->'venue'->>'state',
      coalesce(_payload->'venue'->>'country','US'),
      _payload->'venue'->>'address', _payload->'venue'->>'postal_code',
      NULLIF(_payload->'venue'->>'latitude','')::numeric,
      NULLIF(_payload->'venue'->>'longitude','')::numeric,
      _payload->'venue'->>'timezone')
    RETURNING * INTO v;
    venue_inserted := true;
  END IF;

  new_status := COALESCE(NULLIF(_payload->>'status','')::public.event_status, 'scheduled'::public.event_status);

  SELECT * INTO ev FROM public.events
    WHERE provider = 'seatgeek' AND provider_event_id = ext_id LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO public.events (
      title, performer, category, venue_id, starts_at, image_url, description,
      source, external_event_id, status, provider, provider_event_id, event_url,
      classification, subgenre, last_synced_at, raw
    ) VALUES (
      coalesce(_payload->>'title','Untitled'), _payload->>'performer',
      coalesce(_payload->>'category','other'), v.id,
      coalesce((_payload->>'starts_at')::timestamptz, now() + interval '30 days'),
      _payload->>'image_url', _payload->>'description',
      'seatgeek', ext_id, new_status, 'seatgeek', ext_id, _payload->>'event_url',
      _payload->>'classification', _payload->>'subgenre', now(), _payload->'raw'
    ) RETURNING * INTO ev;
    event_inserted := true;
  ELSE
    UPDATE public.events SET
      title = coalesce(_payload->>'title', title),
      performer = coalesce(_payload->>'performer', performer),
      category = coalesce(_payload->>'category', category),
      venue_id = v.id,
      starts_at = coalesce((_payload->>'starts_at')::timestamptz, starts_at),
      image_url = coalesce(_payload->>'image_url', image_url),
      status = new_status,
      event_url = coalesce(_payload->>'event_url', event_url),
      classification = coalesce(_payload->>'classification', classification),
      subgenre = coalesce(_payload->>'subgenre', subgenre),
      last_synced_at = now(),
      raw = coalesce(_payload->'raw', raw)
    WHERE id = ev.id;
  END IF;

  RETURN jsonb_build_object('event_id', ev.id, 'inserted', event_inserted, 'venue_inserted', venue_inserted);
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_seatgeek_event(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_seatgeek_event(jsonb) TO service_role;