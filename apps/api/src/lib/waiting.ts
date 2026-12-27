/** The wait starts when the driver is due, or when they actually arrive if that is later. */
export const absentFrom = (expectedAt: Date, arrivedAt: Date, waitMinutes: number) =>
  new Date(Math.max(expectedAt.getTime(), arrivedAt.getTime()) + waitMinutes * 60_000);
