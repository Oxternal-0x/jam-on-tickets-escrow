
-- Fix 1: Restrict profiles SELECT to authenticated users only
DROP POLICY IF EXISTS profiles_read_all ON public.profiles;
CREATE POLICY profiles_read_authenticated ON public.profiles
  FOR SELECT TO authenticated USING (true);

-- Fix 2: Harden delivery_seller_insert to also verify the seller subfolder
DROP POLICY IF EXISTS delivery_seller_insert ON storage.objects;
CREATE POLICY delivery_seller_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'delivered-tickets'
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id::text = (storage.foldername(name))[1]
        AND t.seller_id = auth.uid()
        AND t.status = 'awaiting_delivery'::public.transaction_status
    )
  );

-- Fix 3: Default-deny broadcast/presence on realtime.messages.
-- App only uses postgres_changes (governed by public table RLS), so no user
-- should be able to send/receive on arbitrary realtime broadcast/presence topics.
DROP POLICY IF EXISTS "block_broadcast_presence_all" ON realtime.messages;
CREATE POLICY "block_broadcast_presence_all" ON realtime.messages
  AS PERMISSIVE FOR ALL
  TO authenticated, anon
  USING (false)
  WITH CHECK (false);
