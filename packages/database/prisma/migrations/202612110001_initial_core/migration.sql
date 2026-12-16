CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE "ShiftStatus" AS ENUM ('DRAFT','OPEN','CLOSING','NEEDS_REVIEW','CLOSED','LOCKED');
CREATE TYPE "ReadingStatus" AS ENUM ('DRAFT','VERIFIED','LOCKED');
CREATE TYPE "MeterTestDisposition" AS ENUM ('UNKNOWN','RETURNED_TO_SOURCE','REMOVED_FROM_SITE','TRANSFERRED_TO_TANK');
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING','APPROVED','REJECTED');
CREATE TYPE "TankReadingKind" AS ENUM ('OPENING','CLOSING','SPOT');
CREATE TYPE "ReceiptStatus" AS ENUM ('DRAFT','INSPECTING','EXCEPTION','ACCEPTED','POSTED','REVERSED');
CREATE TYPE "MovementKind" AS ENUM ('RECEIPT','TRANSFER_IN','TRANSFER_OUT','NOZZLE_SALE','DIRECT_SALE','TEST_OUT','OTHER_ISSUE','RETURN_IN','ADJUSTMENT_GAIN','ADJUSTMENT_LOSS');
CREATE TYPE "ReconciliationStatus" AS ENUM ('DRAFT','CALCULATED','NEEDS_REVIEW','INVESTIGATING','APPROVED','LOCKED');

CREATE TABLE "Tenant" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "name" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE TABLE "LegalEntity" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL REFERENCES "Tenant"("id"),
  "name" TEXT NOT NULL, "taxNumber" TEXT, "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX "LegalEntity_tenantId_idx" ON "LegalEntity"("tenantId");

CREATE TABLE "Branch" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL REFERENCES "Tenant"("id"),
  "legalEntityId" UUID NOT NULL REFERENCES "LegalEntity"("id"), "code" TEXT NOT NULL, "name" TEXT NOT NULL,
  "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi', "dayBoundaryMinute" INTEGER NOT NULL DEFAULT 360,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "Branch_dayBoundaryMinute_check" CHECK ("dayBoundaryMinute" BETWEEN 0 AND 1439),
  CONSTRAINT "Branch_tenantId_code_key" UNIQUE ("tenantId","code")
);
CREATE INDEX "Branch_tenantId_legalEntityId_idx" ON "Branch"("tenantId","legalEntityId");

CREATE TABLE "AppUser" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL REFERENCES "Tenant"("id"),
  "email" TEXT NOT NULL, "displayName" TEXT NOT NULL, "passwordHash" TEXT, "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "AppUser_tenantId_email_key" UNIQUE ("tenantId","email")
);
CREATE TABLE "UserBranch" (
  "userId" UUID NOT NULL REFERENCES "AppUser"("id"), "branchId" UUID NOT NULL REFERENCES "Branch"("id"),
  "roleCode" TEXT NOT NULL, "validFrom" TIMESTAMPTZ(6) NOT NULL DEFAULT now(), "validTo" TIMESTAMPTZ(6),
  PRIMARY KEY ("userId","branchId","roleCode"),
  CONSTRAINT "UserBranch_dates_check" CHECK ("validTo" IS NULL OR "validTo" > "validFrom")
);
CREATE INDEX "UserBranch_branchId_roleCode_idx" ON "UserBranch"("branchId","roleCode");

CREATE TABLE "Product" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL REFERENCES "Tenant"("id"),
  "code" TEXT NOT NULL, "name" TEXT NOT NULL, "isFuel" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "Product_tenantId_code_key" UNIQUE ("tenantId","code")
);
CREATE TABLE "Tank" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "branchId" UUID NOT NULL REFERENCES "Branch"("id"), "code" TEXT NOT NULL,
  "capacityLiters" DECIMAL(18,3) NOT NULL CHECK ("capacityLiters" > 0),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "Tank_branchId_code_key" UNIQUE ("branchId","code")
);
CREATE INDEX "Tank_tenantId_branchId_idx" ON "Tank"("tenantId","branchId");
CREATE TABLE "TankProductAssignment" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "tankId" UUID NOT NULL REFERENCES "Tank"("id"), "productId" UUID NOT NULL REFERENCES "Product"("id"),
  "validFrom" TIMESTAMPTZ(6) NOT NULL, "validTo" TIMESTAMPTZ(6),
  CONSTRAINT "TankProductAssignment_dates_check" CHECK ("validTo" IS NULL OR "validTo" > "validFrom")
);
CREATE INDEX "TankProductAssignment_tenantId_tankId_validFrom_idx" ON "TankProductAssignment"("tenantId","tankId","validFrom");
ALTER TABLE "TankProductAssignment" ADD CONSTRAINT "TankProductAssignment_no_overlap"
  EXCLUDE USING gist ("tankId" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&);
CREATE TABLE "Nozzle" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "branchId" UUID NOT NULL REFERENCES "Branch"("id"),
  "code" TEXT NOT NULL, "meterModulus" DECIMAL(18,3), "active" BOOLEAN NOT NULL DEFAULT true,
  CONSTRAINT "Nozzle_branchId_code_key" UNIQUE ("branchId","code"),
  CONSTRAINT "Nozzle_meterModulus_check" CHECK ("meterModulus" IS NULL OR "meterModulus" > 0)
);
CREATE INDEX "Nozzle_tenantId_branchId_idx" ON "Nozzle"("tenantId","branchId");
CREATE TABLE "NozzleTankAssignment" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "nozzleId" UUID NOT NULL REFERENCES "Nozzle"("id"), "tankId" UUID NOT NULL REFERENCES "Tank"("id"),
  "validFrom" TIMESTAMPTZ(6) NOT NULL, "validTo" TIMESTAMPTZ(6),
  CONSTRAINT "NozzleTankAssignment_dates_check" CHECK ("validTo" IS NULL OR "validTo" > "validFrom")
);
CREATE INDEX "NozzleTankAssignment_tenantId_nozzleId_validFrom_idx" ON "NozzleTankAssignment"("tenantId","nozzleId","validFrom");
ALTER TABLE "NozzleTankAssignment" ADD CONSTRAINT "NozzleTankAssignment_no_overlap"
  EXCLUDE USING gist ("nozzleId" WITH =, tstzrange("validFrom", "validTo", '[)') WITH &&);

CREATE TABLE "Shift" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "branchId" UUID NOT NULL REFERENCES "Branch"("id"), "openedById" UUID NOT NULL REFERENCES "AppUser"("id"),
  "number" TEXT NOT NULL, "status" "ShiftStatus" NOT NULL DEFAULT 'DRAFT',
  "openedAt" TIMESTAMPTZ(6), "closedAt" TIMESTAMPTZ(6),
  "openingCash" DECIMAL(18,2) NOT NULL DEFAULT 0 CHECK ("openingCash" >= 0),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "Shift_branchId_number_key" UNIQUE ("branchId","number")
);
CREATE INDEX "Shift_tenantId_branchId_status_idx" ON "Shift"("tenantId","branchId","status");
CREATE TABLE "MeterReading" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "shiftId" UUID NOT NULL REFERENCES "Shift"("id"), "nozzleId" UUID NOT NULL REFERENCES "Nozzle"("id"),
  "openingTotalizer" DECIMAL(18,3) NOT NULL CHECK ("openingTotalizer" >= 0),
  "closingTotalizer" DECIMAL(18,3) CHECK ("closingTotalizer" >= 0),
  "approvedTests" DECIMAL(18,3) NOT NULL DEFAULT 0 CHECK ("approvedTests" >= 0),
  "approvedNonSale" DECIMAL(18,3) NOT NULL DEFAULT 0 CHECK ("approvedNonSale" >= 0),
  "rolloverApproved" BOOLEAN NOT NULL DEFAULT false, "source" TEXT NOT NULL,
  "status" "ReadingStatus" NOT NULL DEFAULT 'DRAFT', "recordedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "MeterReading_shiftId_nozzleId_key" UNIQUE ("shiftId","nozzleId")
);
CREATE INDEX "MeterReading_tenantId_shiftId_idx" ON "MeterReading"("tenantId","shiftId");
CREATE TABLE "MeterTest" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "shiftId" UUID NOT NULL REFERENCES "Shift"("id"), "nozzleId" UUID NOT NULL REFERENCES "Nozzle"("id"),
  "sourceTankId" UUID NOT NULL REFERENCES "Tank"("id"), "destinationTankId" UUID REFERENCES "Tank"("id"),
  "liters" DECIMAL(18,3) NOT NULL CHECK ("liters" > 0),
  "disposition" "MeterTestDisposition" NOT NULL DEFAULT 'UNKNOWN',
  "approvalStatus" "ApprovalStatus" NOT NULL DEFAULT 'PENDING', "approvedById" UUID,
  "occurredAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "MeterTest_destination_check" CHECK (
    ("disposition" = 'TRANSFERRED_TO_TANK' AND "destinationTankId" IS NOT NULL AND "destinationTankId" <> "sourceTankId")
    OR ("disposition" <> 'TRANSFERRED_TO_TANK' AND "destinationTankId" IS NULL)
  )
);
CREATE INDEX "MeterTest_tenantId_shiftId_nozzleId_idx" ON "MeterTest"("tenantId","shiftId","nozzleId");
CREATE TABLE "TankReading" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "shiftId" UUID NOT NULL REFERENCES "Shift"("id"), "tankId" UUID NOT NULL REFERENCES "Tank"("id"),
  "kind" "TankReadingKind" NOT NULL, "observedLiters" DECIMAL(18,3) NOT NULL CHECK ("observedLiters" >= 0),
  "correctedLiters" DECIMAL(18,3) CHECK ("correctedLiters" >= 0),
  "temperatureC" DECIMAL(8,3), "waterMm" DECIMAL(10,3) CHECK ("waterMm" >= 0),
  "source" TEXT NOT NULL, "status" "ReadingStatus" NOT NULL DEFAULT 'DRAFT', "measuredAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "TankReading_shiftId_tankId_kind_key" UNIQUE ("shiftId","tankId","kind")
);
CREATE INDEX "TankReading_tenantId_tankId_measuredAt_idx" ON "TankReading"("tenantId","tankId","measuredAt");

CREATE TABLE "FuelReceipt" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "branchId" UUID NOT NULL REFERENCES "Branch"("id"), "shiftId" UUID REFERENCES "Shift"("id"),
  "sourceRef" TEXT NOT NULL, "supplierName" TEXT NOT NULL,
  "status" "ReceiptStatus" NOT NULL DEFAULT 'DRAFT', "receivedAt" TIMESTAMPTZ(6) NOT NULL,
  "postedAt" TIMESTAMPTZ(6),
  CONSTRAINT "FuelReceipt_tenantId_branchId_sourceRef_key" UNIQUE ("tenantId","branchId","sourceRef")
);
CREATE INDEX "FuelReceipt_tenantId_branchId_receivedAt_idx" ON "FuelReceipt"("tenantId","branchId","receivedAt");
CREATE TABLE "FuelReceiptAllocation" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "receiptId" UUID NOT NULL REFERENCES "FuelReceipt"("id"), "tankId" UUID NOT NULL REFERENCES "Tank"("id"),
  "compartmentRef" TEXT NOT NULL, "observedLiters" DECIMAL(18,3) NOT NULL CHECK ("observedLiters" > 0),
  "correctedLiters" DECIMAL(18,3) CHECK ("correctedLiters" >= 0),
  CONSTRAINT "FuelReceiptAllocation_receiptId_tankId_compartmentRef_key" UNIQUE ("receiptId","tankId","compartmentRef")
);
CREATE INDEX "FuelReceiptAllocation_tenantId_tankId_idx" ON "FuelReceiptAllocation"("tenantId","tankId");

CREATE TABLE "StockMovement" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "branchId" UUID NOT NULL REFERENCES "Branch"("id"), "shiftId" UUID REFERENCES "Shift"("id"),
  "tankId" UUID NOT NULL REFERENCES "Tank"("id"), "productId" UUID NOT NULL REFERENCES "Product"("id"),
  "kind" "MovementKind" NOT NULL, "observedLiters" DECIMAL(18,3) NOT NULL CHECK ("observedLiters" > 0),
  "sourceType" TEXT NOT NULL, "sourceId" UUID NOT NULL, "occurredAt" TIMESTAMPTZ(6) NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "StockMovement_source_key" UNIQUE ("tenantId","sourceType","sourceId","kind","tankId")
);
CREATE INDEX "StockMovement_tenantId_branchId_tankId_occurredAt_idx" ON "StockMovement"("tenantId","branchId","tankId","occurredAt");
CREATE TABLE "WetStockReconciliation" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "branchId" UUID NOT NULL REFERENCES "Branch"("id"), "shiftId" UUID NOT NULL REFERENCES "Shift"("id"),
  "tankId" UUID NOT NULL REFERENCES "Tank"("id"), "productId" UUID NOT NULL REFERENCES "Product"("id"),
  "version" INTEGER NOT NULL CHECK ("version" > 0),
  "status" "ReconciliationStatus" NOT NULL DEFAULT 'DRAFT', "ruleVersion" TEXT NOT NULL, "inputHash" TEXT NOT NULL,
  "bookClosing" DECIMAL(18,3) NOT NULL, "physicalClosing" DECIMAL(18,3) NOT NULL,
  "varianceLiters" DECIMAL(18,3) NOT NULL, "throughputLiters" DECIMAL(18,3) NOT NULL,
  "variancePercent" DECIMAL(12,4), "warningLiters" DECIMAL(18,3), "warningPercent" DECIMAL(12,4),
  "calculatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  CONSTRAINT "WetStockReconciliation_shiftId_tankId_version_key" UNIQUE ("shiftId","tankId","version")
);
CREATE INDEX "WetStockReconciliation_tenantId_branchId_status_calculatedAt_idx" ON "WetStockReconciliation"("tenantId","branchId","status","calculatedAt");
CREATE TABLE "AuditEvent" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(), "tenantId" UUID NOT NULL,
  "branchId" UUID, "actorId" UUID, "entityType" TEXT NOT NULL, "entityId" UUID NOT NULL,
  "action" TEXT NOT NULL, "reason" TEXT, "payload" JSONB NOT NULL,
  "occurredAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);
CREATE INDEX "AuditEvent_tenantId_branchId_occurredAt_idx" ON "AuditEvent"("tenantId","branchId","occurredAt");
CREATE INDEX "AuditEvent_tenantId_entityType_entityId_occurredAt_idx" ON "AuditEvent"("tenantId","entityType","entityId","occurredAt");
CREATE FUNCTION reject_audit_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'AuditEvent is append-only';
END;
$$;
CREATE TRIGGER "AuditEvent_append_only" BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION reject_audit_event_mutation();
