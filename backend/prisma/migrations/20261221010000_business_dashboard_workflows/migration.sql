CREATE TYPE "BusinessOrderKind" AS ENUM ('SALE', 'PURCHASE');
CREATE TYPE "BusinessOrderStatus" AS ENUM ('OPEN', 'COMPLETED', 'CANCELLED');

ALTER TABLE "BusinessJob" ADD COLUMN "progressPct" DECIMAL(5,2);

CREATE TABLE "BusinessOrder" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "kind" "BusinessOrderKind" NOT NULL,
  "code" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "businessDate" DATE NOT NULL,
  "expectedDate" DATE,
  "status" "BusinessOrderStatus" NOT NULL DEFAULT 'OPEN',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BusinessOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BusinessOrderLine" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "quantity" DECIMAL(18,3) NOT NULL,
  "unitRate" DECIMAL(18,4) NOT NULL,
  CONSTRAINT "BusinessOrderLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BusinessOrder_companyId_code_key" ON "BusinessOrder"("companyId", "code");
CREATE INDEX "BusinessOrder_companyId_branchId_status_businessDate_idx" ON "BusinessOrder"("companyId", "branchId", "status", "businessDate");
CREATE INDEX "BusinessOrderLine_itemId_idx" ON "BusinessOrderLine"("itemId");

ALTER TABLE "BusinessOrder" ADD CONSTRAINT "BusinessOrder_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusinessOrder" ADD CONSTRAINT "BusinessOrder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusinessOrder" ADD CONSTRAINT "BusinessOrder_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "BusinessAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BusinessOrderLine" ADD CONSTRAINT "BusinessOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "BusinessOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BusinessOrderLine" ADD CONSTRAINT "BusinessOrderLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "BusinessItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
