-- Additive organization foundation. Existing stations remain unassigned until
-- their legal-company mapping has been reviewed and reconciled.
CREATE TYPE "BusinessType" AS ENUM ('PETROL_PUMP', 'RETAIL', 'WHOLESALE', 'SERVICES');

CREATE TABLE "Workspace" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "ownerId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Workspace_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Workspace_ownerId_idx" ON "Workspace"("ownerId");
ALTER TABLE "Workspace" ADD CONSTRAINT "Workspace_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "Company" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "businessType" "BusinessType" NOT NULL,
  "name" TEXT NOT NULL,
  "legalName" TEXT NOT NULL,
  "registrationNo" TEXT,
  "taxRegistrationNo" TEXT,
  "address" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'PKR',
  "timezone" TEXT NOT NULL DEFAULT 'Asia/Karachi',
  "fiscalStartMonth" INTEGER NOT NULL DEFAULT 7,
  "enabledModules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Company_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Company_fiscalStartMonth_check" CHECK ("fiscalStartMonth" BETWEEN 1 AND 12)
);
CREATE INDEX "Company_workspaceId_name_idx" ON "Company"("workspaceId", "name");
ALTER TABLE "Company" ADD CONSTRAINT "Company_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "Branch" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "address" TEXT,
  "phone" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Branch_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Branch_companyId_code_key" ON "Branch"("companyId", "code");
ALTER TABLE "Branch" ADD CONSTRAINT "Branch_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "CompanyMembership" (
  "companyId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" "Role" NOT NULL,
  "permissions" JSONB,
  CONSTRAINT "CompanyMembership_pkey" PRIMARY KEY ("companyId", "userId")
);
CREATE INDEX "CompanyMembership_userId_idx" ON "CompanyMembership"("userId");
ALTER TABLE "CompanyMembership" ADD CONSTRAINT "CompanyMembership_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CompanyMembership" ADD CONSTRAINT "CompanyMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "BranchMembership" (
  "branchId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "permissions" JSONB,
  CONSTRAINT "BranchMembership_pkey" PRIMARY KEY ("branchId", "userId")
);
CREATE INDEX "BranchMembership_userId_idx" ON "BranchMembership"("userId");
ALTER TABLE "BranchMembership" ADD CONSTRAINT "BranchMembership_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BranchMembership" ADD CONSTRAINT "BranchMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Station" ADD COLUMN "branchId" TEXT;
CREATE UNIQUE INDEX "Station_branchId_key" ON "Station"("branchId");
ALTER TABLE "Station" ADD CONSTRAINT "Station_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
