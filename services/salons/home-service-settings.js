"use strict";

/** @file Validate a salon's editable home coverage and travel pricing settings. */
const {
  BookingError,
  money
} = require("../bookings/home-visit-service");
function miles(value, label) {
  if (typeof value !== "string" || !/^\d{1,3}(?:\.\d{1,2})?$/.test(value) || Number(value) <= 0 || Number(value) > 100) {
    throw new BookingError(`${label} must be more than 0 and at most 100 miles, with up to two decimal places.`);
  }
  return Number(value);
}
function validateHomeSettings(body) {
  if (!["0", "1"].includes(body.home_enabled)) throw new BookingError("Choose whether your salon accepts home visits.");
  const maxRoundTripMiles = miles(body.max_round_trip_miles, "The coverage limit");
  if (!Array.isArray(body.bands) || !body.bands.length || body.bands.length > 20) {
    throw new BookingError("Enter between 1 and 20 travel-fee bands.");
  }
  let previous = 0;
  const bands = body.bands.map((row, index) => {
    const upToMiles = miles(row?.upToMiles, `Band ${index + 1}'s distance`);
    if (upToMiles <= previous) throw new BookingError("Travel-band distances must increase from the first band to the last.");
    previous = upToMiles;
    let feePence;
    try {
      feePence = typeof row.fee === "string" ? money(row.fee) : NaN;
    } catch {
      feePence = NaN;
    }
    if (!Number.isFinite(feePence) || feePence > 1000000) {
      throw new BookingError(`Band ${index + 1}'s fee must be between £0 and £10,000, with up to two decimal places.`);
    }
    return {
      upToMiles,
      fee: feePence / 100
    };
  });
  if (maxRoundTripMiles > previous) {
    throw new BookingError(`Increase the last travel-fee band to cover at least ${maxRoundTripMiles} miles, or reduce the coverage limit.`);
  }
  return {
    enabled: body.home_enabled === "1",
    maxRoundTripMiles,
    bands
  };
}

module.exports = {
  validateHomeSettings
};
