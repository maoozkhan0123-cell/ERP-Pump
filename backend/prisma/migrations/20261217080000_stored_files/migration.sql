CREATE TABLE "public"."StoredFile" (
    "id" TEXT NOT NULL,
    "stationId" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StoredFile_stationId_idx" ON "public"."StoredFile"("stationId");
ALTER TABLE "public"."StoredFile" ENABLE ROW LEVEL SECURITY;
