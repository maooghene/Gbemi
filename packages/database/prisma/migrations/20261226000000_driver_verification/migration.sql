-- CreateEnum
CREATE TYPE "DriverStatus" AS ENUM ('DRAFT', 'PENDING', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('LICENCE', 'VEHICLE_LICENCE', 'INSURANCE');

-- CreateTable
CREATE TABLE "DriverProfile" (
    "userId" UUID NOT NULL,
    "status" "DriverStatus" NOT NULL DEFAULT 'DRAFT',
    "ninCheckedAt" TIMESTAMPTZ,
    "ninProvider" TEXT,
    "plate" TEXT NOT NULL,
    "vehicleMake" TEXT NOT NULL,
    "vehicleModel" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "seats" INTEGER NOT NULL,
    "reviewNote" TEXT,
    "reviewedById" UUID,
    "submittedAt" TIMESTAMPTZ,
    "reviewedAt" TIMESTAMPTZ,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "DriverProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "DriverDocument" (
    "userId" UUID NOT NULL,
    "type" "DocumentType" NOT NULL,
    "fileKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "expiresOn" DATE NOT NULL,
    "uploadedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverDocument_pkey" PRIMARY KEY ("userId","type")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriverProfile_plate_key" ON "DriverProfile"("plate");

-- CreateIndex
CREATE INDEX "DriverProfile_status_submittedAt_idx" ON "DriverProfile"("status", "submittedAt");

-- AddForeignKey
ALTER TABLE "DriverProfile" ADD CONSTRAINT "DriverProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverDocument" ADD CONSTRAINT "DriverDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "DriverProfile"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
