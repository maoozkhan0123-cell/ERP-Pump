-- CreateEnum
CREATE TYPE "BusinessAccountType" AS ENUM ('CASH', 'BANK', 'CUSTOMER', 'SUPPLIER', 'CLIENT', 'SUBCONTRACTOR', 'LABOUR', 'EQUIPMENT', 'EXPENSE', 'INCOME', 'EQUITY', 'GENERAL');

-- CreateEnum
CREATE TYPE "BusinessStockMoveKind" AS ENUM ('OPENING', 'IN', 'OUT', 'ADJUST_IN', 'ADJUST_OUT', 'PRODUCE_IN', 'PRODUCE_OUT');

-- CreateEnum
CREATE TYPE "BusinessJobKind" AS ENUM ('PROJECT', 'BATCH_MIX');

-- CreateEnum
CREATE TYPE "BusinessJobStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'ON_HOLD', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "BusinessType" ADD VALUE 'AUTO_PARTS';
ALTER TYPE "BusinessType" ADD VALUE 'CONTRACTOR';
ALTER TYPE "BusinessType" ADD VALUE 'ASPHALT_PLANT';

-- CreateTable
CREATE TABLE "BusinessAccount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "BusinessAccountType" NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "referenceNo" TEXT,
    "notes" TEXT,
    "openingDebit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "openingCredit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "sysKey" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessLedgerEntry" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "counterAccountId" TEXT,
    "businessDate" DATE NOT NULL,
    "docNo" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "debit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "credit" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "deletedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessItem" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'General',
    "unit" TEXT NOT NULL DEFAULT 'Pcs',
    "brand" TEXT,
    "partNo" TEXT,
    "vehicleModel" TEXT,
    "rackLocation" TEXT,
    "purchaseRate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "sellingRate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "reorderLevel" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "openingQty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "openingRate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessStockMove" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "accountId" TEXT,
    "kind" "BusinessStockMoveKind" NOT NULL,
    "businessDate" DATE NOT NULL,
    "docNo" TEXT NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "paymentMode" TEXT,
    "remarks" TEXT,
    "jobId" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "deletedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessStockMove_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessJob" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "kind" "BusinessJobKind" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "clientAccountId" TEXT,
    "location" TEXT,
    "mixGrade" TEXT,
    "contractValue" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "budgetCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "targetQty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unitRate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "status" "BusinessJobStatus" NOT NULL DEFAULT 'ACTIVE',
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessJobEntry" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "itemId" TEXT,
    "accountId" TEXT,
    "entryType" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "docNo" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "unit" TEXT,
    "rate" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
    "deletedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessJobEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BusinessAccount_companyId_type_active_idx" ON "BusinessAccount"("companyId", "type", "active");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessAccount_companyId_code_key" ON "BusinessAccount"("companyId", "code");

-- CreateIndex
CREATE INDEX "BusinessLedgerEntry_companyId_branchId_businessDate_idx" ON "BusinessLedgerEntry"("companyId", "branchId", "businessDate");

-- CreateIndex
CREATE INDEX "BusinessLedgerEntry_companyId_accountId_businessDate_idx" ON "BusinessLedgerEntry"("companyId", "accountId", "businessDate");

-- CreateIndex
CREATE INDEX "BusinessLedgerEntry_sourceType_sourceId_idx" ON "BusinessLedgerEntry"("sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "BusinessItem_companyId_category_active_idx" ON "BusinessItem"("companyId", "category", "active");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessItem_companyId_sku_key" ON "BusinessItem"("companyId", "sku");

-- CreateIndex
CREATE INDEX "BusinessStockMove_companyId_branchId_businessDate_idx" ON "BusinessStockMove"("companyId", "branchId", "businessDate");

-- CreateIndex
CREATE INDEX "BusinessStockMove_companyId_itemId_businessDate_idx" ON "BusinessStockMove"("companyId", "itemId", "businessDate");

-- CreateIndex
CREATE INDEX "BusinessStockMove_companyId_docNo_idx" ON "BusinessStockMove"("companyId", "docNo");

-- CreateIndex
CREATE INDEX "BusinessJob_companyId_kind_status_idx" ON "BusinessJob"("companyId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessJob_companyId_code_key" ON "BusinessJob"("companyId", "code");

-- CreateIndex
CREATE INDEX "BusinessJobEntry_companyId_jobId_businessDate_idx" ON "BusinessJobEntry"("companyId", "jobId", "businessDate");

-- AddForeignKey
ALTER TABLE "BusinessAccount" ADD CONSTRAINT "BusinessAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessLedgerEntry" ADD CONSTRAINT "BusinessLedgerEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessLedgerEntry" ADD CONSTRAINT "BusinessLedgerEntry_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessLedgerEntry" ADD CONSTRAINT "BusinessLedgerEntry_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "BusinessAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessLedgerEntry" ADD CONSTRAINT "BusinessLedgerEntry_counterAccountId_fkey" FOREIGN KEY ("counterAccountId") REFERENCES "BusinessAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessItem" ADD CONSTRAINT "BusinessItem_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessStockMove" ADD CONSTRAINT "BusinessStockMove_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessStockMove" ADD CONSTRAINT "BusinessStockMove_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessStockMove" ADD CONSTRAINT "BusinessStockMove_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "BusinessItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessStockMove" ADD CONSTRAINT "BusinessStockMove_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "BusinessAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessStockMove" ADD CONSTRAINT "BusinessStockMove_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "BusinessJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessJob" ADD CONSTRAINT "BusinessJob_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessJob" ADD CONSTRAINT "BusinessJob_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessJob" ADD CONSTRAINT "BusinessJob_clientAccountId_fkey" FOREIGN KEY ("clientAccountId") REFERENCES "BusinessAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessJobEntry" ADD CONSTRAINT "BusinessJobEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessJobEntry" ADD CONSTRAINT "BusinessJobEntry_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "BusinessJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessJobEntry" ADD CONSTRAINT "BusinessJobEntry_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "BusinessItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
