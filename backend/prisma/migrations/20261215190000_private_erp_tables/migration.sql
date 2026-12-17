-- ERP users authenticate through the NestJS API, not Supabase Data API.
-- Keep every ERP table inaccessible to anon/authenticated API roles even when
-- the Supabase project's Data API is enabled. The table owner used by Prisma
-- continues to access these tables normally (FORCE RLS is not set).
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'User', 'UserStation', 'Station', 'FinancialYear', 'VoucherSequence',
    'Account', 'AccountAttachment', 'Journal', 'JournalLine', 'Product',
    'RateHistory', 'Tank', 'TankCalibration', 'Nozzle', 'MeterAdjustment',
    'Employee', 'ShiftTemplate', 'Shift', 'NozzleReading', 'TankDip',
    'StockMovement', 'Purchase', 'PurchaseLine', 'CreditSale', 'Collection',
    'LubeSale', 'LubeSaleLine', 'DirectSale', 'SupplyLot', 'SupplyDelivery',
    'CashVoucher', 'Denomination', 'DayClose', 'AuditLog'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END $$;
