"use strict";

/** @file Home-address validation, saved salon origins, travel bands, and treatment scheduling. */
const METERS_PER_MILE = 1609.344;
const HOME_SETUP_MINUTES = 20;
const DEFAULT_BANDS = Object.freeze([{
  upToMiles: 3,
  fee: 5
}, {
  upToMiles: 6,
  fee: 8
}, {
  upToMiles: 10,
  fee: 12
}]);
class BookingError extends Error {
  /** Attach an HTTP status to a domain validation error. */
  constructor(message, status = 400, code = "invalid_booking") {
    super(message);
    this.status = status;
    this.code = code;
  }
}
function money(value) {
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(String(value))) {
    throw new BookingError("The pricing configuration is invalid.", 503, "configuration");
  }
  return Math.round(Number(value) * 100);
}
function validateAddress(value) {
  if (typeof value !== "string") {
    throw new BookingError("Enter your full street address and postcode.");
  }
  const address = value.trim().replace(/\s+/g, " ");
  if (address.length < 10 || address.length > 500 || /[\x00-\x1f\x7f]/.test(value)) {
    throw new BookingError("Enter a full address of 10 to 500 characters, including the postcode.");
  }
  return address;
}
function rejectQuoteOverrides(body) {
  const forbidden = ["price", "service_price", "travel_fee", "total", "quoted_total", "distance", "duration", "outbound_duration_minutes", "return_duration_minutes", "outbound_distance_meters", "return_distance_meters", "round_trip_distance_meters", "reserved_start", "reserved_end", "latitude", "longitude", "setup_minutes", "setupMinutes", "treatment_start", "treatmentStart"];
  if (forbidden.some(key => Object.prototype.hasOwnProperty.call(body, key))) {
    throw new BookingError("Travel estimates and prices must be calculated by the server.");
  }
}
function savedSalonOrigin(salon) {
  if (!salon || typeof salon !== "object" || typeof salon.address !== "string" || typeof salon.city !== "string" || !salon.address.trim() || !salon.city.trim()) return null;
  try {
    // Directory coordinates may be approximate. Always geocode the current
    // owner/admin-maintained street address when creating a home-service quote.
    return {
      address: validateAddress(`${salon.address.trim()}, ${salon.city.trim()}`)
    };
  } catch {
    return null;
  }
}
function homeConfig(salonOrId, env = process.env) {
  const record = salonOrId && typeof salonOrId === "object" ? salonOrId : null;
  const salonId = record ? record.id : salonOrId;
  let overrides;
  try {
    overrides = JSON.parse(env.HOME_SERVICE_SALONS_JSON || "{}");
    if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) throw new Error();
  } catch {
    throw new BookingError("Home visits are unavailable because the salon configuration is invalid.", 503, "configuration");
  }
  let saved = record?.home_service_settings;
  try {
    if (typeof saved === "string") saved = JSON.parse(saved);
    if (saved != null && (typeof saved !== "object" || Array.isArray(saved))) throw new Error();
  } catch {
    throw new BookingError("The salon's home-visit settings need attention.", 503, "configuration");
  }
  const salon = {
    ...(overrides[String(salonId)] || {}),
    ...(saved || {})
  };
  const origin = record ? savedSalonOrigin(record) : salon.originVerified === true ? salon.origin : null;
  const bands = salon.bands || DEFAULT_BANDS;
  let previous = 0;
  if (!Array.isArray(bands) || !bands.length || bands.length > 20) {
    throw new BookingError("The travel pricing configuration is invalid.", 503, "configuration");
  }
  const validatedBands = bands.map(band => {
    const limit = Number(band.upToMiles);
    if (!Number.isFinite(limit) || limit <= previous || limit > 100) {
      throw new BookingError("Travel bands must have increasing distance limits.", 503, "configuration");
    }
    previous = limit;
    const feePence = money(band.fee);
    if (feePence > 1000000) throw new BookingError("Travel fees must be at most £10,000.", 503, "configuration");
    return {
      upToMiles: limit,
      feePence
    };
  });
  const maxRoundTripMiles = Number(salon.maxRoundTripMiles ?? previous);
  const departureBufferMinutes = Number(salon.departureBufferMinutes ?? 5);
  const returnBufferMinutes = Number(salon.returnBufferMinutes ?? 5);
  if (!Number.isFinite(maxRoundTripMiles) || maxRoundTripMiles <= 0 || maxRoundTripMiles > previous || ![departureBufferMinutes, returnBufferMinutes].every(n => Number.isInteger(n) && n >= 0 && n <= 120)) {
    throw new BookingError("The travel coverage or buffers are invalid.", 503, "configuration");
  }
  return {
    acceptingHomeVisits: salon.enabled !== false,
    enabled: env.HOME_SERVICE_ENABLED === "true" && salon.enabled !== false && (!record?.status || record.status === "active"),
    origin,
    bands: validatedBands,
    maxRoundTripMiles,
    departureBufferMinutes,
    returnBufferMinutes
  };
}
function requireHomeConfig(config) {
  if (!config.enabled) throw new BookingError("This salon is not accepting home visits.", 403, "disabled");
  if (!config.origin) throw new BookingError("The salon needs a full saved street address and city before accepting home visits.", 503, "origin");
}
function travelFee(roundTripMeters, config) {
  if (!Number.isFinite(roundTripMeters) || roundTripMeters < 0) {
    throw new BookingError("The routing provider returned an invalid distance.", 503, "routing");
  }
  // Compare unrounded road distance. Display rounding never moves a band boundary.
  const miles = roundTripMeters / METERS_PER_MILE;
  const outsideCoverage = () => new BookingError(`This address is outside the salon's home-service area. The limit is ${config.maxRoundTripMiles} miles for the outward and return road journeys combined. Choose a closer address or contact the salon.`, 422, "out_of_area");
  if (miles > config.maxRoundTripMiles) throw outsideCoverage();
  const band = config.bands.find(item => miles <= item.upToMiles);
  if (!band) throw outsideCoverage();
  return band.feePence;
}
function scheduleHome(arrival, serviceDuration, route, config) {
  const outbound = route.outbound.durationMinutes;
  const returning = route.return.durationMinutes;
  if (!Number.isInteger(serviceDuration) || serviceDuration < 1 || serviceDuration > 1440 || ![outbound, returning].every(n => Number.isInteger(n) && n > 0 && n <= 1440)) {
    throw new BookingError("The service or travel duration is invalid.", 503, "routing");
  }
  const shift = (date, minutes) => new Date(date.getTime() + minutes * 60000);
  const departure = shift(arrival, -outbound);
  const treatmentStart = shift(arrival, HOME_SETUP_MINUTES);
  const completion = shift(treatmentStart, serviceDuration);
  const returned = shift(completion, returning);
  return {
    arrival,
    departure,
    treatmentStart,
    completion,
    returned,
    reservedStart: shift(departure, -config.departureBufferMinutes),
    reservedEnd: shift(returned, config.returnBufferMinutes)
  };
}

module.exports = {
  METERS_PER_MILE,
  HOME_SETUP_MINUTES,
  DEFAULT_BANDS,
  BookingError,
  money,
  validateAddress,
  rejectQuoteOverrides,
  homeConfig,
  requireHomeConfig,
  travelFee,
  scheduleHome
};
