REVOKE EXECUTE ON FUNCTION public.simulate_payment_authorization(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.simulate_refund(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.simulate_seller_transfer(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.mark_transaction_protected_for_testing(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.ensure_demo_payment_account(uuid) FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.simulate_payment_authorization(uuid, text, text) IS 'DEPRECATED: demo payments retired; replaced by Base escrow verification';
COMMENT ON FUNCTION public.simulate_refund(uuid, text) IS 'DEPRECATED: demo payments retired';
COMMENT ON FUNCTION public.simulate_seller_transfer(uuid) IS 'DEPRECATED: demo payments retired';
COMMENT ON FUNCTION public.mark_transaction_protected_for_testing(uuid) IS 'DEPRECATED: test-only bypass retired';
CREATE OR REPLACE FUNCTION public.calc_transaction_amounts(_price numeric, _quantity integer)
 RETURNS TABLE(subtotal numeric, buyer_fee numeric, seller_fee numeric, total numeric, seller_proceeds numeric)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s jsonb; buyer_pct numeric; seller_pct numeric; min_fee numeric; sub numeric; bf numeric; sf numeric;
BEGIN
  SELECT value INTO s FROM public.platform_settings WHERE key = 'fees';
  buyer_pct := COALESCE((s->>'buyer_pct')::numeric, 0.03);
  seller_pct := COALESCE((s->>'seller_pct')::numeric, 0.03);
  min_fee := COALESCE((s->>'min_fee')::numeric, 1);
  sub := round(_price * _quantity, 2);
  IF sub > 0 THEN
    bf := greatest(round(sub * buyer_pct, 2), min_fee);
    sf := greatest(round(sub * seller_pct, 2), min_fee);
  ELSE bf := 0; sf := 0; END IF;
  subtotal := sub; buyer_fee := bf; seller_fee := sf; total := sub + bf; seller_proceeds := sub - sf;
  RETURN NEXT;
END;
$function$;