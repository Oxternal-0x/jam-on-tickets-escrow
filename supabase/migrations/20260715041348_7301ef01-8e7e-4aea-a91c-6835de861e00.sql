
-- Add named FKs to profiles so PostgREST can embed profile records.
-- profiles.id already references auth.users(id) 1:1, so these FKs are safe:
-- any seller/actor/requester with a user row also has a profile row.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'listings_seller_id_profiles_fkey') THEN
    ALTER TABLE public.listings
      ADD CONSTRAINT listings_seller_id_profiles_fkey
      FOREIGN KEY (seller_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_actor_id_profiles_fkey') THEN
    ALTER TABLE public.audit_logs
      ADD CONSTRAINT audit_logs_actor_id_profiles_fkey
      FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_requests_requester_id_profiles_fkey') THEN
    ALTER TABLE public.event_requests
      ADD CONSTRAINT event_requests_requester_id_profiles_fkey
      FOREIGN KEY (requester_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;
END $$;
