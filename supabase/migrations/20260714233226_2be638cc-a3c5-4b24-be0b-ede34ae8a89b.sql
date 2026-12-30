
-- listing-evidence: uploader path prefix = user id / listing id / ...
CREATE POLICY "evidence_owner_read" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'listing-evidence' AND (auth.uid()::text = (storage.foldername(name))[1] OR public.is_staff(auth.uid())));
CREATE POLICY "evidence_owner_insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'listing-evidence' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "evidence_owner_delete" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'listing-evidence' AND (auth.uid()::text = (storage.foldername(name))[1] OR public.is_staff(auth.uid())));

-- delivered-tickets: path = seller_id / transaction_id / file
CREATE POLICY "delivery_participants_read" ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'delivered-tickets' AND (
    public.is_staff(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.ticket_deliveries d
      JOIN public.transactions t ON t.id = d.transaction_id
      WHERE d.storage_path = name AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())
    )
  )
);
CREATE POLICY "delivery_seller_insert" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'delivered-tickets' AND auth.uid()::text = (storage.foldername(name))[1]);

-- event-images + public-avatars: read for everyone, staff writes
CREATE POLICY "event_images_public_read" ON storage.objects FOR SELECT USING (bucket_id = 'event-images');
CREATE POLICY "event_images_staff_write" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'event-images' AND public.is_staff(auth.uid()));
CREATE POLICY "avatars_public_read" ON storage.objects FOR SELECT USING (bucket_id = 'public-avatars');
CREATE POLICY "avatars_owner_write" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'public-avatars' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "avatars_owner_update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'public-avatars' AND auth.uid()::text = (storage.foldername(name))[1]);
