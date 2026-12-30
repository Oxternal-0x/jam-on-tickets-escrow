-- The insert guard and RLS policy require verification_status = 'pending' for new listings;
-- the column default was 'unreviewed', so every seller draft insert was rejected.
ALTER TABLE public.listings ALTER COLUMN verification_status SET DEFAULT 'pending';