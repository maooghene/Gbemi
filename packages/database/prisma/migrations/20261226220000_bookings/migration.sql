-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('HELD', 'CONFIRMED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "tripId" UUID NOT NULL,
    "passengerId" UUID NOT NULL,
    "fromPosition" INTEGER NOT NULL,
    "toPosition" INTEGER NOT NULL,
    "seats" INTEGER NOT NULL,
    "fareKobo" INTEGER NOT NULL,
    "feeKobo" INTEGER NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'HELD',
    "pin" TEXT NOT NULL,
    "freeCancelHours" INTEGER NOT NULL,
    "graceMinutes" INTEGER NOT NULL,
    "graceCutoffHours" INTEGER NOT NULL,
    "holdExpiresAt" TIMESTAMPTZ NOT NULL,
    "paidAt" TIMESTAMPTZ,
    "paymentProvider" TEXT,
    "cancelledAt" TIMESTAMPTZ,
    "refundDue" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Booking_tripId_status_idx" ON "Booking"("tripId", "status");

-- CreateIndex
CREATE INDEX "Booking_passengerId_createdAt_idx" ON "Booking"("passengerId", "createdAt");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_passengerId_fkey" FOREIGN KEY ("passengerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
