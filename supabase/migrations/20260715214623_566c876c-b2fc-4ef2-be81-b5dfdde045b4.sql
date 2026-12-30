
-- 1. Enum values
ALTER TYPE transaction_status ADD VALUE IF NOT EXISTS 'reserved';
ALTER TYPE transaction_status ADD VALUE IF NOT EXISTS 'reservation_expired';
