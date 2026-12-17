-- CreateTable
CREATE TABLE "AccountAttachment" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "note" TEXT,
    "businessDate" DATE NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccountAttachment_stationId_accountId_businessDate_idx" ON "AccountAttachment"("stationId", "accountId", "businessDate");

-- AddForeignKey
ALTER TABLE "AccountAttachment" ADD CONSTRAINT "AccountAttachment_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
