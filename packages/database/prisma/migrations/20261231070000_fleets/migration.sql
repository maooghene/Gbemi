CREATE TYPE "FleetMemberKind" AS ENUM ('OWNER', 'MANAGER', 'DRIVER');
CREATE TYPE "PayTo" AS ENUM ('DRIVER', 'FLEET');

ALTER TABLE "DriverProfile" ALTER COLUMN "plate" DROP NOT NULL,
    ALTER COLUMN "vehicleMake" DROP NOT NULL,
    ALTER COLUMN "vehicleModel" DROP NOT NULL,
    ALTER COLUMN "colour" DROP NOT NULL,
    ALTER COLUMN "seats" DROP NOT NULL;

ALTER TABLE "Trip" ADD COLUMN "plate" TEXT, ADD COLUMN "vehicle" TEXT, ADD COLUMN "fleetId" UUID;

CREATE TABLE "Fleet" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "payTo" "PayTo" NOT NULL DEFAULT 'DRIVER',
    "bankName" TEXT,
    "accountName" TEXT,
    "accountNumber" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Fleet_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FleetMember" (
    "id" UUID NOT NULL,
    "fleetId" UUID NOT NULL,
    "userId" UUID,
    "contact" TEXT NOT NULL,
    "kind" "FleetMemberKind" NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FleetMember_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FleetVehicle" (
    "id" UUID NOT NULL,
    "fleetId" UUID NOT NULL,
    "plate" TEXT NOT NULL,
    "vehicleMake" TEXT NOT NULL,
    "vehicleModel" TEXT NOT NULL,
    "colour" TEXT NOT NULL,
    "seats" INTEGER NOT NULL,
    "status" "DriverStatus" NOT NULL DEFAULT 'DRAFT',
    "reviewNote" TEXT,
    "driverId" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FleetVehicle_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "FleetVehicleDocument" (
    "vehicleId" UUID NOT NULL,
    "type" "DocumentType" NOT NULL,
    "fileKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "expiresOn" DATE NOT NULL,
    "uploadedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FleetVehicleDocument_pkey" PRIMARY KEY ("vehicleId","type")
);

CREATE UNIQUE INDEX "Fleet_name_key" ON "Fleet"("name");
CREATE UNIQUE INDEX "FleetMember_userId_key" ON "FleetMember"("userId");
CREATE UNIQUE INDEX "FleetMember_fleetId_contact_key" ON "FleetMember"("fleetId", "contact");
CREATE INDEX "FleetMember_contact_idx" ON "FleetMember"("contact");
CREATE UNIQUE INDEX "FleetVehicle_plate_key" ON "FleetVehicle"("plate");
CREATE UNIQUE INDEX "FleetVehicle_driverId_key" ON "FleetVehicle"("driverId");

ALTER TABLE "Trip" ADD CONSTRAINT "Trip_fleetId_fkey" FOREIGN KEY ("fleetId") REFERENCES "Fleet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FleetMember" ADD CONSTRAINT "FleetMember_fleetId_fkey" FOREIGN KEY ("fleetId") REFERENCES "Fleet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FleetMember" ADD CONSTRAINT "FleetMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FleetVehicle" ADD CONSTRAINT "FleetVehicle_fleetId_fkey" FOREIGN KEY ("fleetId") REFERENCES "Fleet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FleetVehicle" ADD CONSTRAINT "FleetVehicle_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "FleetVehicleDocument" ADD CONSTRAINT "FleetVehicleDocument_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "FleetVehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
