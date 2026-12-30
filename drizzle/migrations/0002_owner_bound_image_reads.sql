DROP POLICY IF EXISTS event_images_public_read ON storage.objects;
DROP POLICY IF EXISTS avatars_public_read ON storage.objects;
CREATE POLICY event_images_owner_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'event-images' AND (owner_id = (select auth.uid()::text) OR public.is_staff(auth.uid())));
CREATE POLICY avatars_owner_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'public-avatars' AND (owner_id = (select auth.uid()::text) OR public.is_staff(auth.uid())));