-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('SCHEDULED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" UUID NOT NULL,
    "driverId" UUID NOT NULL,
    "routeId" UUID NOT NULL,
    "status" "TripStatus" NOT NULL DEFAULT 'SCHEDULED',
    "departsAt" TIMESTAMPTZ NOT NULL,
    "seats" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripStop" (
    "tripId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "locationId" UUID NOT NULL,
    "expectedAt" TIMESTAMPTZ,

    CONSTRAINT "TripStop_pkey" PRIMARY KEY ("tripId","position")
);

-- CreateTable
CREATE TABLE "TripLeg" (
    "tripId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "seatsTaken" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TripLeg_pkey" PRIMARY KEY ("tripId","position")
);

-- CreateTable
CREATE TABLE "TripFare" (
    "tripId" UUID NOT NULL,
    "fromPosition" INTEGER NOT NULL,
    "toPosition" INTEGER NOT NULL,
    "amountKobo" INTEGER NOT NULL,

    CONSTRAINT "TripFare_pkey" PRIMARY KEY ("tripId","fromPosition","toPosition")
);

-- CreateIndex
CREATE INDEX "Trip_driverId_departsAt_idx" ON "Trip"("driverId", "departsAt");

-- CreateIndex
CREATE INDEX "Trip_routeId_departsAt_idx" ON "Trip"("routeId", "departsAt");

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "Route"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripStop" ADD CONSTRAINT "TripStop_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripStop" ADD CONSTRAINT "TripStop_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripLeg" ADD CONSTRAINT "TripLeg_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripFare" ADD CONSTRAINT "TripFare_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
