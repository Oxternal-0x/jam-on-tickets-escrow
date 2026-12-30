CREATE OR REPLACE FUNCTION public.profile_is_visible(_profile_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND (
    _profile_id = auth.uid()
    OR public.is_staff(auth.uid())
    OR EXISTS (SELECT 1 FROM public.listings l WHERE l.seller_id = _profile_id AND l.status IN ('active','reserved','sold'))
    OR EXISTS (SELECT 1 FROM public.transactions t WHERE (t.buyer_id = auth.uid() AND t.seller_id = _profile_id) OR (t.seller_id = auth.uid() AND t.buyer_id = _profile_id))
  )
$$;
REVOKE EXECUTE ON FUNCTION public.profile_is_visible(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_is_visible(uuid) TO authenticated;

DROP POLICY IF EXISTS profiles_read_authenticated ON public.profiles;
CREATE POLICY profiles_read_scoped ON public.profiles FOR SELECT TO authenticated
  USING (public.profile_is_visible(id));

DROP POLICY IF EXISTS reviews_public_read ON public.reviews;
CREATE POLICY reviews_read_scoped ON public.reviews FOR SELECT TO authenticated
  USING (reviewer_id = auth.uid() OR reviewed_user_id = auth.uid() OR public.is_staff(auth.uid()) OR public.profile_is_visible(reviewed_user_id));