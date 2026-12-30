
DROP POLICY IF EXISTS msg_attach_read ON storage.objects;
CREATE POLICY msg_attach_read ON storage.objects FOR SELECT USING (
  bucket_id = 'message-attachments'
  AND auth.uid() IS NOT NULL
  AND (
    public.is_staff(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.transactions t
      WHERE t.id::text = (storage.foldername(objects.name))[1]
        AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())
    )
  )
);

DROP POLICY IF EXISTS msg_attach_insert ON storage.objects;
CREATE POLICY msg_attach_insert ON storage.objects FOR INSERT WITH CHECK (
  bucket_id = 'message-attachments'
  AND auth.uid() IS NOT NULL
  AND (storage.foldername(objects.name))[2] = auth.uid()::text
  AND EXISTS (
    SELECT 1 FROM public.transactions t
    WHERE t.id::text = (storage.foldername(objects.name))[1]
      AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())
      AND t.status IN ('funds_protected','awaiting_delivery','delivered','buyer_review_period','completed')
  )
);

DROP POLICY IF EXISTS msg_attach_delete ON storage.objects;
CREATE POLICY msg_attach_delete ON storage.objects FOR DELETE USING (
  bucket_id = 'message-attachments'
  AND auth.uid() IS NOT NULL
  AND (storage.foldername(objects.name))[2] = auth.uid()::text
);
