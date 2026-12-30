
-- ============================================================
-- ENUMS
-- ============================================================
CREATE TYPE public.app_role AS ENUM ('user', 'moderator', 'support', 'admin');
CREATE TYPE public.account_status AS ENUM ('active', 'suspended', 'closed');
CREATE TYPE public.verification_level AS ENUM ('unverified', 'email', 'phone', 'id_verified');
CREATE TYPE public.listing_status AS ENUM ('draft','pending_review','active','reserved','sold','expired','cancelled','rejected','suspended');
CREATE TYPE public.evidence_review_status AS ENUM ('pending','approved','rejected');
CREATE TYPE public.delivery_method AS ENUM ('digital_transfer','mobile_transfer','pdf_release','physical_exchange');
CREATE TYPE public.transaction_status AS ENUM ('draft','awaiting_payment','payment_processing','funds_protected','awaiting_delivery','delivered','buyer_review_period','completed','cancelled','refunded','disputed');
CREATE TYPE public.dispute_status AS ENUM ('open','under_review','resolved_buyer','resolved_seller','cancelled');
CREATE TYPE public.report_status AS ENUM ('open','under_review','actioned','dismissed');
CREATE TYPE public.event_status AS ENUM ('scheduled','postponed','cancelled','completed');

-- ============================================================
-- HELPER: updated_at trigger
-- ============================================================
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

-- ============================================================
-- PROFILES
-- ============================================================
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  home_city TEXT,
  bio TEXT,
  buyer_rating NUMERIC(3,2),
  seller_rating NUMERIC(3,2),
  completed_sales_count INT NOT NULL DEFAULT 0,
  completed_purchase_count INT NOT NULL DEFAULT 0,
  cancellation_count INT NOT NULL DEFAULT 0,
  verification_level public.verification_level NOT NULL DEFAULT 'unverified',
  account_status public.account_status NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT profiles_rating_buyer_range CHECK (buyer_rating IS NULL OR (buyer_rating >= 1 AND buyer_rating <= 5)),
  CONSTRAINT profiles_rating_seller_range CHECK (seller_rating IS NULL OR (seller_rating >= 1 AND seller_rating <= 5))
);
GRANT SELECT ON public.profiles TO anon;
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================
-- USER ROLES + has_role (security definer)
-- ============================================================
CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

CREATE OR REPLACE FUNCTION public.is_staff(_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role IN ('admin','moderator','support'));
$$;

-- ============================================================
-- WALLETS
-- ============================================================
CREATE TABLE public.wallet_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  wallet_address TEXT NOT NULL,
  chain_id INT NOT NULL,
  wallet_provider TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(chain_id, wallet_address)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wallet_connections TO authenticated;
GRANT ALL ON public.wallet_connections TO service_role;
ALTER TABLE public.wallet_connections ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- VENUES + EVENTS
-- ============================================================
CREATE TABLE public.venues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  address TEXT,
  city TEXT NOT NULL,
  state TEXT,
  postal_code TEXT,
  country TEXT NOT NULL DEFAULT 'US',
  latitude NUMERIC(9,6),
  longitude NUMERIC(9,6),
  timezone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.venues TO anon, authenticated;
GRANT ALL ON public.venues TO service_role;
ALTER TABLE public.venues ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  performer TEXT,
  category TEXT NOT NULL,
  venue_id UUID NOT NULL REFERENCES public.venues(id),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ,
  image_url TEXT,
  description TEXT,
  source TEXT,
  external_event_id TEXT,
  status public.event_status NOT NULL DEFAULT 'scheduled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.events TO anon, authenticated;
GRANT ALL ON public.events TO service_role;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_events_starts_at ON public.events(starts_at);
CREATE INDEX idx_events_venue ON public.events(venue_id);
CREATE TRIGGER trg_events_updated BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================
-- LISTINGS
-- ============================================================
CREATE TABLE public.listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id),
  title TEXT,
  ticket_type TEXT,
  quantity_total INT NOT NULL,
  quantity_available INT NOT NULL,
  section TEXT,
  "row" TEXT,
  seat_start TEXT,
  seat_end TEXT,
  general_admission BOOLEAN NOT NULL DEFAULT false,
  accessibility_seating BOOLEAN NOT NULL DEFAULT false,
  original_provider TEXT,
  delivery_method public.delivery_method NOT NULL,
  price_per_ticket NUMERIC(12,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  seller_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  status public.listing_status NOT NULL DEFAULT 'draft',
  verification_status TEXT NOT NULL DEFAULT 'unreviewed',
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT listings_price_nonneg CHECK (price_per_ticket >= 0),
  CONSTRAINT listings_qty_positive CHECK (quantity_total > 0),
  CONSTRAINT listings_qty_available_range CHECK (quantity_available >= 0 AND quantity_available <= quantity_total)
);
GRANT SELECT ON public.listings TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.listings TO authenticated;
GRANT ALL ON public.listings TO service_role;
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_listings_event ON public.listings(event_id);
CREATE INDEX idx_listings_status ON public.listings(status);
CREATE INDEX idx_listings_seller ON public.listings(seller_id);
CREATE TRIGGER trg_listings_updated BEFORE UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.listing_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  uploader_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  file_type TEXT,
  review_status public.evidence_review_status NOT NULL DEFAULT 'pending',
  reviewer_id UUID REFERENCES auth.users(id),
  review_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.listing_evidence TO authenticated;
GRANT ALL ON public.listing_evidence TO service_role;
ALTER TABLE public.listing_evidence ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- TRANSACTIONS
-- ============================================================
CREATE TABLE public.transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id),
  buyer_id UUID NOT NULL REFERENCES auth.users(id),
  seller_id UUID NOT NULL REFERENCES auth.users(id),
  quantity INT NOT NULL,
  subtotal NUMERIC(12,2) NOT NULL,
  buyer_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  seller_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  network_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL,
  seller_proceeds NUMERIC(12,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  payment_method TEXT,
  escrow_provider TEXT NOT NULL DEFAULT 'demo',
  escrow_reference TEXT,
  blockchain_network TEXT,
  blockchain_tx_hash TEXT,
  smart_contract_address TEXT,
  status public.transaction_status NOT NULL DEFAULT 'draft',
  buyer_review_deadline TIMESTAMPTZ,
  seller_delivery_deadline TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  CONSTRAINT tx_buyer_ne_seller CHECK (buyer_id <> seller_id),
  CONSTRAINT tx_qty_positive CHECK (quantity > 0),
  CONSTRAINT tx_amounts_nonneg CHECK (subtotal >= 0 AND total >= 0 AND seller_proceeds >= 0)
);
GRANT SELECT, INSERT, UPDATE ON public.transactions TO authenticated;
GRANT ALL ON public.transactions TO service_role;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_tx_buyer ON public.transactions(buyer_id);
CREATE INDEX idx_tx_seller ON public.transactions(seller_id);
CREATE INDEX idx_tx_listing ON public.transactions(listing_id);
CREATE TRIGGER trg_tx_updated BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.transaction_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES auth.users(id),
  event_type TEXT NOT NULL,
  previous_status public.transaction_status,
  new_status public.transaction_status,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.transaction_events TO authenticated;
GRANT ALL ON public.transaction_events TO service_role;
ALTER TABLE public.transaction_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.ticket_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES auth.users(id),
  storage_path TEXT,
  transfer_reference TEXT,
  delivery_method public.delivery_method NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  delivered_at TIMESTAMPTZ,
  viewed_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.ticket_deliveries TO authenticated;
GRANT ALL ON public.ticket_deliveries TO service_role;
ALTER TABLE public.ticket_deliveries ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- CONVERSATIONS + MESSAGES
-- ============================================================
CREATE TABLE public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL UNIQUE REFERENCES public.transactions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.conversations TO authenticated;
GRANT ALL ON public.conversations TO service_role;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id UUID REFERENCES auth.users(id),
  body TEXT NOT NULL,
  message_type TEXT NOT NULL DEFAULT 'user',
  attachment_path TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_messages_conversation ON public.messages(conversation_id);

-- ============================================================
-- DISPUTES / REVIEWS / REPORTS / NOTIFICATIONS / SAVED SEARCHES / SETTINGS / AUDIT
-- ============================================================
CREATE TABLE public.disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  opened_by UUID NOT NULL REFERENCES auth.users(id),
  reason TEXT NOT NULL,
  description TEXT,
  status public.dispute_status NOT NULL DEFAULT 'open',
  assigned_to UUID REFERENCES auth.users(id),
  resolution TEXT,
  refund_amount NUMERIC(12,2),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE ON public.disputes TO authenticated;
GRANT ALL ON public.disputes TO service_role;
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL REFERENCES public.transactions(id) ON DELETE CASCADE,
  reviewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reviewed_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reviewer_role TEXT NOT NULL,
  rating INT NOT NULL,
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(transaction_id, reviewer_id),
  CONSTRAINT reviews_rating_range CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT reviews_role CHECK (reviewer_role IN ('buyer','seller'))
);
GRANT SELECT, INSERT ON public.reviews TO authenticated;
GRANT SELECT ON public.reviews TO anon;
GRANT ALL ON public.reviews TO service_role;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  target_id UUID NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status public.report_status NOT NULL DEFAULT 'open',
  assigned_to UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
GRANT SELECT, INSERT ON public.reports TO authenticated;
GRANT ALL ON public.reports TO service_role;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  action_url TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_notifications_user ON public.notifications(user_id);

CREATE TABLE public.saved_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  query TEXT,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  notification_enabled BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_searches TO authenticated;
GRANT ALL ON public.saved_searches TO service_role;
ALTER TABLE public.saved_searches ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.platform_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key TEXT NOT NULL UNIQUE,
  value JSONB NOT NULL,
  updated_by UUID REFERENCES auth.users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.platform_settings TO anon, authenticated;
GRANT ALL ON public.platform_settings TO service_role;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES auth.users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT ALL ON public.audit_logs TO service_role;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- RLS POLICIES
-- ============================================================

-- profiles: everyone can read; user updates own; user inserts own via trigger
CREATE POLICY "profiles_read_all" ON public.profiles FOR SELECT USING (true);
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_staff_update" ON public.profiles FOR UPDATE TO authenticated USING (public.is_staff(auth.uid()));

-- user_roles: users read their own; staff read all; only service_role writes
CREATE POLICY "user_roles_read_own" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.is_staff(auth.uid()));

-- wallets
CREATE POLICY "wallets_own_all" ON public.wallet_connections FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- venues + events: public read; staff write
CREATE POLICY "venues_public_read" ON public.venues FOR SELECT USING (true);
CREATE POLICY "venues_staff_write" ON public.venues FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

CREATE POLICY "events_public_read" ON public.events FOR SELECT USING (true);
CREATE POLICY "events_staff_write" ON public.events FOR ALL TO authenticated USING (public.is_staff(auth.uid())) WITH CHECK (public.is_staff(auth.uid()));

-- listings: public sees active; owner sees own; staff sees all
CREATE POLICY "listings_public_active" ON public.listings FOR SELECT USING (status = 'active');
CREATE POLICY "listings_owner_read" ON public.listings FOR SELECT TO authenticated USING (auth.uid() = seller_id OR public.is_staff(auth.uid()));
CREATE POLICY "listings_owner_insert" ON public.listings FOR INSERT TO authenticated WITH CHECK (auth.uid() = seller_id);
CREATE POLICY "listings_owner_update" ON public.listings FOR UPDATE TO authenticated USING (auth.uid() = seller_id OR public.is_staff(auth.uid())) WITH CHECK (auth.uid() = seller_id OR public.is_staff(auth.uid()));
CREATE POLICY "listings_owner_delete" ON public.listings FOR DELETE TO authenticated USING (auth.uid() = seller_id OR public.is_staff(auth.uid()));

-- listing_evidence: uploader only + staff
CREATE POLICY "evidence_owner_read" ON public.listing_evidence FOR SELECT TO authenticated USING (auth.uid() = uploader_id OR public.is_staff(auth.uid()));
CREATE POLICY "evidence_owner_insert" ON public.listing_evidence FOR INSERT TO authenticated WITH CHECK (auth.uid() = uploader_id);
CREATE POLICY "evidence_staff_update" ON public.listing_evidence FOR UPDATE TO authenticated USING (public.is_staff(auth.uid()));

-- transactions: participants + staff
CREATE POLICY "tx_participants_read" ON public.transactions FOR SELECT TO authenticated USING (auth.uid() = buyer_id OR auth.uid() = seller_id OR public.is_staff(auth.uid()));
CREATE POLICY "tx_buyer_insert" ON public.transactions FOR INSERT TO authenticated WITH CHECK (auth.uid() = buyer_id);
CREATE POLICY "tx_staff_update" ON public.transactions FOR UPDATE TO authenticated USING (public.is_staff(auth.uid()));

CREATE POLICY "tx_events_read" ON public.transaction_events FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())) OR public.is_staff(auth.uid())
);
CREATE POLICY "tx_events_insert_staff" ON public.transaction_events FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()));

CREATE POLICY "ticket_delivery_participants" ON public.ticket_deliveries FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())) OR public.is_staff(auth.uid())
);
CREATE POLICY "ticket_delivery_seller_insert" ON public.ticket_deliveries FOR INSERT TO authenticated WITH CHECK (auth.uid() = seller_id);
CREATE POLICY "ticket_delivery_seller_update" ON public.ticket_deliveries FOR UPDATE TO authenticated USING (auth.uid() = seller_id OR public.is_staff(auth.uid()));

-- conversations & messages: only participants of the underlying transaction
CREATE POLICY "conv_participants_read" ON public.conversations FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())) OR public.is_staff(auth.uid())
);
CREATE POLICY "conv_participants_insert" ON public.conversations FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid()))
);

CREATE POLICY "messages_participants_read" ON public.messages FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.conversations c JOIN public.transactions t ON t.id = c.transaction_id WHERE c.id = conversation_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())) OR public.is_staff(auth.uid())
);
CREATE POLICY "messages_participants_insert" ON public.messages FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = sender_id AND EXISTS (SELECT 1 FROM public.conversations c JOIN public.transactions t ON t.id = c.transaction_id WHERE c.id = conversation_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid()))
);
CREATE POLICY "messages_update_read" ON public.messages FOR UPDATE TO authenticated USING (
  EXISTS (SELECT 1 FROM public.conversations c JOIN public.transactions t ON t.id = c.transaction_id WHERE c.id = conversation_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid()))
);

-- disputes
CREATE POLICY "disputes_participants_read" ON public.disputes FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid())) OR public.is_staff(auth.uid())
);
CREATE POLICY "disputes_participants_insert" ON public.disputes FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = opened_by AND EXISTS (SELECT 1 FROM public.transactions t WHERE t.id = transaction_id AND (t.buyer_id = auth.uid() OR t.seller_id = auth.uid()))
);
CREATE POLICY "disputes_staff_update" ON public.disputes FOR UPDATE TO authenticated USING (public.is_staff(auth.uid()));

-- reviews: public read; author writes for own completed transaction
CREATE POLICY "reviews_public_read" ON public.reviews FOR SELECT USING (true);
CREATE POLICY "reviews_author_insert" ON public.reviews FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = reviewer_id AND EXISTS (
    SELECT 1 FROM public.transactions t WHERE t.id = transaction_id
      AND t.status = 'completed'
      AND ((t.buyer_id = auth.uid() AND reviewer_role = 'buyer' AND reviewed_user_id = t.seller_id)
        OR (t.seller_id = auth.uid() AND reviewer_role = 'seller' AND reviewed_user_id = t.buyer_id))
  )
);

-- reports
CREATE POLICY "reports_own_read" ON public.reports FOR SELECT TO authenticated USING (auth.uid() = reporter_id OR public.is_staff(auth.uid()));
CREATE POLICY "reports_own_insert" ON public.reports FOR INSERT TO authenticated WITH CHECK (auth.uid() = reporter_id);
CREATE POLICY "reports_staff_update" ON public.reports FOR UPDATE TO authenticated USING (public.is_staff(auth.uid()));

-- notifications
CREATE POLICY "notif_own_read" ON public.notifications FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "notif_own_update" ON public.notifications FOR UPDATE TO authenticated USING (auth.uid() = user_id);

-- saved_searches
CREATE POLICY "saved_searches_own" ON public.saved_searches FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- platform_settings: public read; staff write
CREATE POLICY "settings_public_read" ON public.platform_settings FOR SELECT USING (true);
CREATE POLICY "settings_admin_write" ON public.platform_settings FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- audit_logs: staff only read
CREATE POLICY "audit_staff_read" ON public.audit_logs FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- ============================================================
-- AUTO-CREATE PROFILE ON SIGNUP
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url'
  )
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'user') ON CONFLICT DO NOTHING;
  RETURN NEW;
END; $$;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
