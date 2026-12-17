-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'MANAGER', 'ACCOUNTANT', 'OPERATOR');

-- CreateEnum
CREATE TYPE "AccountNature" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('GROUP', 'GENERAL', 'CUSTOMER', 'SUPPLIER', 'BANK', 'CASH', 'EMPLOYEE', 'EXPENSE', 'PARTNER', 'INCOME', 'INVENTORY');

-- CreateEnum
CREATE TYPE "DrCr" AS ENUM ('DR', 'CR');

-- CreateEnum
CREATE TYPE "ProductCategory" AS ENUM ('FUEL', 'LUBRICANT');

-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "DocStatus" AS ENUM ('POSTED', 'DELETED');

-- CreateEnum
CREATE TYPE "ShortExcessMode" AS ENUM ('SHORT_EXCESS_ACCOUNT', 'NOZZLE_MAN_ACCOUNT');

-- CreateEnum
CREATE TYPE "CreditLimitMode" AS ENUM ('WARN', 'BLOCK');

-- CreateEnum
CREATE TYPE "DipFrequency" AS ENUM ('PER_SHIFT', 'PER_DAY');

-- CreateEnum
CREATE TYPE "PaymentMode" AS ENUM ('CASH', 'CREDIT', 'BANK');

-- CreateEnum
CREATE TYPE "CollectionType" AS ENUM ('CASH_SALE', 'CARD', 'BANK');

-- CreateEnum
CREATE TYPE "CashVoucherType" AS ENUM ('CASH_IN', 'CASH_OUT', 'EXPENSE', 'BANK_DEPOSIT', 'BANK_WITHDRAWAL', 'BANK_TRANSFER');

-- CreateEnum
CREATE TYPE "VoucherType" AS ENUM ('OPENING', 'METER_SALE', 'TANK_DIP', 'PURCHASE', 'CREDIT_SALE', 'COLLECTION', 'LUBE_SALE', 'DIRECT_SALE', 'SUPPLY_IN', 'SUPPLY_OUT', 'CASH_IN', 'CASH_OUT', 'EXPENSE', 'BANK', 'JOURNAL', 'SHIFT_CLOSE', 'DAY_CLOSE', 'YEAR_CLOSE', 'REVERSAL');

-- CreateEnum
CREATE TYPE "StockMoveType" AS ENUM ('OPENING', 'PURCHASE', 'METER_SALE', 'DIRECT_SALE', 'LUBE_SALE', 'DIP_ADJUSTMENT', 'SUPPLY_TRANSFER', 'REVERSAL');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'OPERATOR',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "tokenVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserStation" (
    "userId" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "permissions" JSONB,

    CONSTRAINT "UserStation_pkey" PRIMARY KEY ("userId","stationId")
);

-- CreateTable
CREATE TABLE "Station" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "phone" TEXT,
    "ntn" TEXT,
    "logoUrl" TEXT,
    "shortExcessMode" "ShortExcessMode" NOT NULL DEFAULT 'SHORT_EXCESS_ACCOUNT',
    "creditLimitMode" "CreditLimitMode" NOT NULL DEFAULT 'WARN',
    "dipFrequency" "DipFrequency" NOT NULL DEFAULT 'PER_DAY',
    "dipTolerancePct" DECIMAL(6,3) NOT NULL DEFAULT 0.5,
    "postDipVariance" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Station_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialYear" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "FinancialYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoucherSequence" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "financialYearId" TEXT NOT NULL,
    "voucherType" "VoucherType" NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "VoucherSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nature" "AccountNature" NOT NULL,
    "type" "AccountType" NOT NULL DEFAULT 'GENERAL',
    "isGroup" BOOLEAN NOT NULL DEFAULT false,
    "parentId" TEXT,
    "systemKey" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "phone" TEXT,
    "cnic" TEXT,
    "address" TEXT,
    "vehicleNumbers" TEXT[],
    "creditLimit" DECIMAL(18,2),
    "openingBalance" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "openingType" "DrCr" NOT NULL DEFAULT 'DR',
    "bankAccountNo" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Journal" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "financialYearId" TEXT NOT NULL,
    "voucherType" "VoucherType" NOT NULL,
    "voucherNo" INTEGER NOT NULL,
    "voucherRef" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "businessDate" DATE NOT NULL,
    "narration" TEXT,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "reversalOfId" TEXT,
    "isReversed" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Journal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL,
    "journalId" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "narration" TEXT,
    "businessDate" DATE NOT NULL,
    "chequeNo" TEXT,
    "clearedAt" DATE,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "category" "ProductCategory" NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'Ltr',
    "brand" TEXT,
    "packSize" TEXT,
    "barcode" TEXT,
    "reorderLevel" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "avgCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "stockQty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "sellingRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "purchaseRate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateHistory" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sellingRate" DECIMAL(18,2) NOT NULL,
    "purchaseRate" DECIMAL(18,2) NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "remarks" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RateHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tank" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "capacity" DECIMAL(18,3) NOT NULL,
    "deadStock" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "stockQty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Tank_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TankCalibration" (
    "id" TEXT NOT NULL,
    "tankId" TEXT NOT NULL,
    "mm" DECIMAL(10,1) NOT NULL,
    "liters" DECIMAL(18,3) NOT NULL,

    CONSTRAINT "TankCalibration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Nozzle" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "unitNo" INTEGER NOT NULL,
    "name" TEXT,
    "productId" TEXT NOT NULL,
    "tankId" TEXT NOT NULL,
    "currentMeter" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Nozzle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MeterAdjustment" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "nozzleId" TEXT NOT NULL,
    "oldMeter" DECIMAL(18,3) NOT NULL,
    "newMeter" DECIMAL(18,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MeterAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "cnic" TEXT,
    "designation" TEXT NOT NULL DEFAULT 'Nozzle Man',
    "accountId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShiftTemplate" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ShiftTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "status" "ShiftStatus" NOT NULL DEFAULT 'OPEN',
    "openedById" TEXT,
    "closedById" TEXT,
    "meterValue" DECIMAL(18,2),
    "creditValue" DECIMAL(18,2),
    "cardBankValue" DECIMAL(18,2),
    "directValue" DECIMAL(18,2),
    "cashExpected" DECIMAL(18,2),
    "cashCounted" DECIMAL(18,2),
    "shortExcess" DECIMAL(18,2),
    "shortExcessMode" "ShortExcessMode",
    "chargedEmployeeId" TEXT,
    "closeJournalId" TEXT,
    "remarks" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NozzleReading" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "shiftId" TEXT NOT NULL,
    "nozzleId" TEXT NOT NULL,
    "employeeId" TEXT,
    "segmentNo" INTEGER NOT NULL DEFAULT 1,
    "fromAt" TIMESTAMP(3) NOT NULL,
    "toAt" TIMESTAMP(3),
    "openingMeter" DECIMAL(18,3) NOT NULL,
    "closingMeter" DECIMAL(18,3),
    "testLiters" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "salesLiters" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "rate" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "costRate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "journalId" TEXT,

    CONSTRAINT "NozzleReading_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TankDip" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "tankId" TEXT NOT NULL,
    "shiftId" TEXT,
    "businessDate" DATE NOT NULL,
    "dipMm" DECIMAL(10,1) NOT NULL,
    "dipLiters" DECIMAL(18,3) NOT NULL,
    "bookStock" DECIMAL(18,3) NOT NULL,
    "varianceL" DECIMAL(18,3) NOT NULL,
    "variancePct" DECIMAL(9,3) NOT NULL,
    "flagged" BOOLEAN NOT NULL DEFAULT false,
    "journalId" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TankDip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "tankId" TEXT,
    "businessDate" DATE NOT NULL,
    "type" "StockMoveType" NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "costRate" DECIMAL(18,4) NOT NULL,
    "value" DECIMAL(18,2) NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Purchase" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "invoiceNo" TEXT,
    "businessDate" DATE NOT NULL,
    "tankerNo" TEXT,
    "freight" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "tax" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "remarks" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "journalId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "tankId" TEXT,
    "qty" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "dipBeforeMm" DECIMAL(10,1),
    "dipAfterMm" DECIMAL(10,1),
    "dipBeforeL" DECIMAL(18,3),
    "dipAfterL" DECIMAL(18,3),
    "decantShortL" DECIMAL(18,3),

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditSale" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "vehicleNo" TEXT,
    "slipBookNo" TEXT NOT NULL,
    "slipNo" INTEGER NOT NULL,
    "productId" TEXT NOT NULL,
    "liters" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "shiftId" TEXT,
    "employeeId" TEXT,
    "businessDate" DATE NOT NULL,
    "remarks" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "journalId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "CreditSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Collection" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "type" "CollectionType" NOT NULL,
    "accountId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reference" TEXT,
    "shiftId" TEXT,
    "businessDate" DATE NOT NULL,
    "remarks" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "journalId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Collection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LubeSale" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "paymentMode" "PaymentMode" NOT NULL,
    "customerId" TEXT,
    "bankAccountId" TEXT,
    "businessDate" DATE NOT NULL,
    "shiftId" TEXT,
    "subTotal" DECIMAL(18,2) NOT NULL,
    "discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,2) NOT NULL,
    "remarks" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "journalId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "LubeSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LubeSaleLine" (
    "id" TEXT NOT NULL,
    "lubeSaleId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "costRate" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "LubeSaleLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DirectSale" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "paymentMode" "PaymentMode" NOT NULL,
    "customerId" TEXT,
    "partyName" TEXT,
    "vehicleNo" TEXT,
    "tankId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "liters" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "costRate" DECIMAL(18,4) NOT NULL,
    "businessDate" DATE NOT NULL,
    "shiftId" TEXT,
    "remarks" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "journalId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "DirectSale_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyLot" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "lotNo" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "freight" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "otherExpense" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vehicleNo" TEXT,
    "businessDate" DATE NOT NULL,
    "remarks" TEXT,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "journalId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SupplyLot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplyDelivery" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "lotId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "freight" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "vehicleNo" TEXT,
    "businessDate" DATE NOT NULL,
    "remarks" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "journalId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SupplyDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashVoucher" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "docNo" TEXT NOT NULL,
    "type" "CashVoucherType" NOT NULL,
    "fromAccountId" TEXT NOT NULL,
    "toAccountId" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "chequeNo" TEXT,
    "receiptUrl" TEXT,
    "businessDate" DATE NOT NULL,
    "shiftId" TEXT,
    "narration" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "journalId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "CashVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Denomination" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "shiftId" TEXT,
    "businessDate" DATE NOT NULL,
    "counts" JSONB NOT NULL,
    "total" DECIMAL(18,2) NOT NULL,
    "systemCash" DECIMAL(18,2) NOT NULL,
    "difference" DECIMAL(18,2) NOT NULL,
    "remarks" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Denomination_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DayClose" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "closed" BOOLEAN NOT NULL DEFAULT true,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedById" TEXT,
    "pumpControlDiff" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "journalId" TEXT,
    "remarks" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenedById" TEXT,

    CONSTRAINT "DayClose_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "stationId" TEXT,
    "userId" TEXT,
    "ip" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Station_code_key" ON "Station"("code");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialYear_stationId_name_key" ON "FinancialYear"("stationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "VoucherSequence_stationId_financialYearId_voucherType_key" ON "VoucherSequence"("stationId", "financialYearId", "voucherType");

-- CreateIndex
CREATE INDEX "Account_stationId_type_idx" ON "Account"("stationId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "Account_stationId_code_key" ON "Account"("stationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Account_stationId_systemKey_key" ON "Account"("stationId", "systemKey");

-- CreateIndex
CREATE UNIQUE INDEX "Journal_reversalOfId_key" ON "Journal"("reversalOfId");

-- CreateIndex
CREATE INDEX "Journal_stationId_businessDate_idx" ON "Journal"("stationId", "businessDate");

-- CreateIndex
CREATE INDEX "Journal_sourceType_sourceId_idx" ON "Journal"("sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "Journal_stationId_financialYearId_voucherType_voucherNo_key" ON "Journal"("stationId", "financialYearId", "voucherType", "voucherNo");

-- CreateIndex
CREATE INDEX "JournalLine_stationId_accountId_businessDate_idx" ON "JournalLine"("stationId", "accountId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "Product_stationId_name_key" ON "Product"("stationId", "name");

-- CreateIndex
CREATE INDEX "RateHistory_stationId_productId_effectiveAt_idx" ON "RateHistory"("stationId", "productId", "effectiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "Tank_stationId_name_key" ON "Tank"("stationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "TankCalibration_tankId_mm_key" ON "TankCalibration"("tankId", "mm");

-- CreateIndex
CREATE UNIQUE INDEX "Nozzle_stationId_unitNo_key" ON "Nozzle"("stationId", "unitNo");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_accountId_key" ON "Employee"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "ShiftTemplate_stationId_name_key" ON "ShiftTemplate"("stationId", "name");

-- CreateIndex
CREATE INDEX "Shift_stationId_status_idx" ON "Shift"("stationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_stationId_businessDate_templateId_key" ON "Shift"("stationId", "businessDate", "templateId");

-- CreateIndex
CREATE UNIQUE INDEX "NozzleReading_shiftId_nozzleId_segmentNo_key" ON "NozzleReading"("shiftId", "nozzleId", "segmentNo");

-- CreateIndex
CREATE INDEX "TankDip_stationId_businessDate_idx" ON "TankDip"("stationId", "businessDate");

-- CreateIndex
CREATE INDEX "StockMovement_stationId_productId_businessDate_idx" ON "StockMovement"("stationId", "productId", "businessDate");

-- CreateIndex
CREATE INDEX "Purchase_stationId_businessDate_idx" ON "Purchase"("stationId", "businessDate");

-- CreateIndex
CREATE INDEX "CreditSale_stationId_businessDate_idx" ON "CreditSale"("stationId", "businessDate");

-- CreateIndex
CREATE INDEX "CreditSale_stationId_slipBookNo_slipNo_idx" ON "CreditSale"("stationId", "slipBookNo", "slipNo");

-- CreateIndex
CREATE INDEX "Collection_stationId_businessDate_idx" ON "Collection"("stationId", "businessDate");

-- CreateIndex
CREATE INDEX "LubeSale_stationId_businessDate_idx" ON "LubeSale"("stationId", "businessDate");

-- CreateIndex
CREATE INDEX "DirectSale_stationId_businessDate_idx" ON "DirectSale"("stationId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "SupplyLot_stationId_lotNo_key" ON "SupplyLot"("stationId", "lotNo");

-- CreateIndex
CREATE INDEX "CashVoucher_stationId_businessDate_idx" ON "CashVoucher"("stationId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "Denomination_shiftId_key" ON "Denomination"("shiftId");

-- CreateIndex
CREATE INDEX "Denomination_stationId_businessDate_idx" ON "Denomination"("stationId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "DayClose_stationId_businessDate_key" ON "DayClose"("stationId", "businessDate");

-- CreateIndex
CREATE INDEX "AuditLog_stationId_entity_createdAt_idx" ON "AuditLog"("stationId", "entity", "createdAt");

-- AddForeignKey
ALTER TABLE "UserStation" ADD CONSTRAINT "UserStation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserStation" ADD CONSTRAINT "UserStation_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialYear" ADD CONSTRAINT "FinancialYear_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_reversalOfId_fkey" FOREIGN KEY ("reversalOfId") REFERENCES "Journal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_journalId_fkey" FOREIGN KEY ("journalId") REFERENCES "Journal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateHistory" ADD CONSTRAINT "RateHistory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tank" ADD CONSTRAINT "Tank_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tank" ADD CONSTRAINT "Tank_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TankCalibration" ADD CONSTRAINT "TankCalibration_tankId_fkey" FOREIGN KEY ("tankId") REFERENCES "Tank"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nozzle" ADD CONSTRAINT "Nozzle_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nozzle" ADD CONSTRAINT "Nozzle_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Nozzle" ADD CONSTRAINT "Nozzle_tankId_fkey" FOREIGN KEY ("tankId") REFERENCES "Tank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MeterAdjustment" ADD CONSTRAINT "MeterAdjustment_nozzleId_fkey" FOREIGN KEY ("nozzleId") REFERENCES "Nozzle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShiftTemplate" ADD CONSTRAINT "ShiftTemplate_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "Station"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ShiftTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NozzleReading" ADD CONSTRAINT "NozzleReading_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NozzleReading" ADD CONSTRAINT "NozzleReading_nozzleId_fkey" FOREIGN KEY ("nozzleId") REFERENCES "Nozzle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NozzleReading" ADD CONSTRAINT "NozzleReading_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TankDip" ADD CONSTRAINT "TankDip_tankId_fkey" FOREIGN KEY ("tankId") REFERENCES "Tank"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TankDip" ADD CONSTRAINT "TankDip_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LubeSaleLine" ADD CONSTRAINT "LubeSaleLine_lubeSaleId_fkey" FOREIGN KEY ("lubeSaleId") REFERENCES "LubeSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplyDelivery" ADD CONSTRAINT "SupplyDelivery_lotId_fkey" FOREIGN KEY ("lotId") REFERENCES "SupplyLot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Denomination" ADD CONSTRAINT "Denomination_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
