
-- ============================================================================
-- RC1.1 Batch A Closeout (retry, storage cleaned via Storage API separately)
-- ============================================================================

-- 1) Prevent anonymous role enumeration via has_role/is_staff RPCs.
REVOKE EXECUTE ON FUNCTION public.is_staff(uuid) FROM anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_staff(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- 2) Fixture teardown (order: dependents first).

DELETE FROM public.messages
 WHERE id IN ('cccccccc-cccc-cccc-cccc-cccccccccccc',
              'ffffffff-ffff-ffff-ffff-ffffffffffff')
    OR conversation_id IN ('88888888-8888-8888-8888-888888888888',
                           'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
                           '99999999-9999-9999-9999-999999999999');

DELETE FROM public.transaction_events
 WHERE transaction_id IN ('77777777-7777-7777-7777-777777777777',
                          'dddddddd-dddd-dddd-dddd-dddddddddddd');
DELETE FROM public.payment_events
 WHERE transaction_id IN ('77777777-7777-7777-7777-777777777777',
                          'dddddddd-dddd-dddd-dddd-dddddddddddd');
DELETE FROM public.payment_intents
 WHERE transaction_id IN ('77777777-7777-7777-7777-777777777777',
                          'dddddddd-dddd-dddd-dddd-dddddddddddd');
DELETE FROM public.refunds
 WHERE transaction_id IN ('77777777-7777-7777-7777-777777777777',
                          'dddddddd-dddd-dddd-dddd-dddddddddddd');
DELETE FROM public.seller_transfers
 WHERE transaction_id IN ('77777777-7777-7777-7777-777777777777',
                          'dddddddd-dddd-dddd-dddd-dddddddddddd');
DELETE FROM public.ticket_deliveries
 WHERE transaction_id IN ('77777777-7777-7777-7777-777777777777',
                          'dddddddd-dddd-dddd-dddd-dddddddddddd');
DELETE FROM public.reviews
 WHERE transaction_id IN ('77777777-7777-7777-7777-777777777777',
                          'dddddddd-dddd-dddd-dddd-dddddddddddd');

DELETE FROM public.disputes
 WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    OR transaction_id IN ('77777777-7777-7777-7777-777777777777',
                          'dddddddd-dddd-dddd-dddd-dddddddddddd');

DELETE FROM public.conversation_reads
 WHERE conversation_id IN ('88888888-8888-8888-8888-888888888888',
                           'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
                           '99999999-9999-9999-9999-999999999999');
DELETE FROM public.conversations
 WHERE id IN ('88888888-8888-8888-8888-888888888888',
              'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
              '99999999-9999-9999-9999-999999999999');

DELETE FROM public.transactions
 WHERE id IN ('77777777-7777-7777-7777-777777777777',
              'dddddddd-dddd-dddd-dddd-dddddddddddd');

DELETE FROM public.listing_evidence
 WHERE listing_id IN ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
                      '3212668d-9225-4a09-be85-d8567e710903');
DELETE FROM public.listings
 WHERE id IN ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
              '3212668d-9225-4a09-be85-d8567e710903')
    OR seller_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';

DELETE FROM public.event_requests
 WHERE requester_id::text ~ '^(1{8}|2{8}|3{8}|4{8})'
    OR created_event_id = '66666666-6666-6666-6666-666666666666';

DELETE FROM public.events WHERE id = '66666666-6666-6666-6666-666666666666';
DELETE FROM public.venues WHERE id = '55555555-5555-5555-5555-555555555555';

DELETE FROM public.notifications
 WHERE user_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';
DELETE FROM public.audit_logs
 WHERE actor_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';
DELETE FROM public.payment_accounts
 WHERE user_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';
DELETE FROM public.payouts
 WHERE seller_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';
DELETE FROM public.saved_searches
 WHERE user_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';
DELETE FROM public.wallet_connections
 WHERE user_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';
DELETE FROM public.reports
 WHERE reporter_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';

-- Also clean up transient users created for the HTTP tamper matrix
DELETE FROM public.user_roles
 WHERE user_id IN (SELECT id FROM auth.users WHERE email ~ '^rc1(sender|buyer|other|s2|b2|o2)\+');
DELETE FROM public.profiles
 WHERE id IN (SELECT id FROM auth.users WHERE email ~ '^rc1(sender|buyer|other|s2|b2|o2)\+');

DELETE FROM public.user_roles
 WHERE user_id::text ~ '^(1{8}|2{8}|3{8}|4{8})';
DELETE FROM public.profiles
 WHERE id::text ~ '^(1{8}|2{8}|3{8}|4{8})';

DELETE FROM auth.users
 WHERE id::text ~ '^(1{8}|2{8}|3{8}|4{8})'
    OR email ~ '^rc1(sender|buyer|other|s2|b2|o2)\+';

-- 3) Drop the RC1 test scaffolding
DROP TABLE IF EXISTS public._rc1_test_results;
DROP FUNCTION IF EXISTS public._rc1_run_as(uuid);
