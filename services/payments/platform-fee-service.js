"use strict";

const crypto = require("crypto");
const {
  money
} = require("../bookings/home-visit-service");
const pounds = pence => (Number(pence) / 100).toFixed(2);
function calculateFee(setting, basePence) {
  if (!setting || !Number(setting.enabled)) return 0;
  if (!Number.isSafeInteger(basePence) || basePence < 0) throw new Error("Invalid fee basis");
  const fee = setting.fee_mode === "percentage" ? Math.round(basePence * Number(setting.percentage_basis_points) / 10000) : Number(setting.fixed_pence);
  if (!Number.isSafeInteger(fee) || fee < 0 || fee > 100000) throw new Error("Invalid platform fee");
  return fee;
}
async function quoteFee(db, bookingType, servicePrice, travelPence = 0, lock = false) {
  if (!["salon", "home"].includes(bookingType)) throw new Error("Invalid visit type");
  const [[setting]] = await db.execute(`SELECT * FROM platform_fee_settings WHERE booking_type = ?${lock ? " FOR SHARE" : ""}`, [bookingType]);
  const basePence = money(servicePrice) + travelPence;
  const feePence = calculateFee(setting, basePence);
  if (feePence > 0 && feePence < 30) throw Object.assign(new Error("The configured platform fee is below Stripe's £0.30 GBP minimum. Ask an administrator to increase the fee setting."), {
    status: 503
  });
  const signature = crypto.createHash("sha256").update(JSON.stringify(setting ? [setting.booking_type, setting.enabled, setting.fee_mode, setting.fixed_pence, setting.percentage_basis_points, setting.version] : [])).digest("hex");
  return {
    feePence,
    version: Number(setting?.version || 1),
    signature,
    enabled: Boolean(Number(setting?.enabled)),
    feeMode: setting?.fee_mode || "fixed",
    basePence,
    platformFee: pounds(feePence),
    grandTotal: pounds(basePence + feePence),
    salonPayable: pounds(basePence),
    payNow: pounds(feePence)
  };
}

module.exports = {
  calculateFee,
  quoteFee,
  pounds
};
