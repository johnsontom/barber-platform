"use strict";

/** @file Home-visit quote preparation, expiry checks, and immutable pricing snapshots. */
const crypto = require("crypto");
const {
  loadBookingContext,
  getAvailableSlots,
  findSlot,
  addMinutes,
  toMysqlDateTime,
  parseDateTimeLocal,
  formatDateOnly
} = require("./appointment-service");
const {
  HOME_SETUP_MINUTES,
  BookingError,
  money,
  validateAddress,
  homeConfig,
  requireHomeConfig,
  travelFee,
  scheduleHome
} = require("./home-visit-service");
const QUOTE_LIFETIME_MS = 10 * 60 * 1000;
const QUOTE_COLUMNS = `q.booking_type, q.service_address, q.service_price AS saved_service_price,
  q.service_duration_minutes AS saved_duration_minutes, q.outbound_distance_meters,
  q.outbound_duration_minutes, q.return_distance_meters, q.return_duration_minutes,
  q.round_trip_distance_meters, q.travel_fee, q.quoted_total, q.estimated_departure_at,
  q.estimated_completion_at, q.estimated_return_at, q.reserved_start, q.reserved_end`;
function pricingSignature(context, config) {
  return crypto.createHash("sha256").update(JSON.stringify({
    servicePrice: context.selectedService.price,
    duration: context.selectedService.duration_minutes,
    setupMinutes: HOME_SETUP_MINUTES,
    config
  })).digest("hex");
}
async function prepareHomeQuote(connection, {
  salonId,
  serviceId,
  barberId,
  appointmentValue,
  address,
  routing,
  configForSalon = homeConfig
}) {
  const arrival = parseDateTimeLocal(appointmentValue);
  if (!arrival || arrival <= new Date()) throw new BookingError("Choose a valid future arrival time.");
  const context = await loadBookingContext(connection, {
    salonId,
    serviceId,
    barberId
  });
  if (!context?.selectedService || !context.selectedBarber) {
    throw new BookingError("Choose a barber who offers the selected treatment at this salon.");
  }
  const config = configForSalon(context.salon);
  requireHomeConfig(config);
  const enteredAddress = validateAddress(address);
  const duration = Number(context.selectedService.duration_minutes);
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
    throw new BookingError("The salon needs to configure this treatment's duration.", 503);
  }
  // Home hours cover arrival, setup and treatment. Check that interval
  // before routing, then check the full journey and buffers for diary conflicts.
  const parameters = {
    salonId,
    serviceId,
    barberId,
    dateValue: formatDateOnly(arrival),
    appointmentValue,
    bookingType: "home"
  };
  const baseline = findSlot((await getAvailableSlots(connection, parameters)).slots, appointmentValue);
  if (!baseline?.available) throw new BookingError("This arrival time is unavailable. Choose another time.", 409, "unavailable");
  let origin;
  try {
    origin = await routing.resolveOrigin(config.origin);
  } catch (error) {
    if (error instanceof BookingError && ["address", "invalid_booking", "origin"].includes(error.code)) {
      throw new BookingError("The salon's saved address could not be verified. Ask the salon to update its street address and postcode.", 503, "origin");
    }
    throw error;
  }
  const destination = await routing.geocode(enteredAddress);
  const route = await routing.roundTrip({
    origin,
    destination,
    arrival,
    serviceDuration: duration
  });
  if (![route?.outbound, route?.return].every(leg => Number.isInteger(leg?.distanceMeters) && leg.distanceMeters >= 0 && leg.distanceMeters <= 4294967295)) {
    throw new BookingError("The routing provider returned an invalid journey.", 503, "routing");
  }
  const roundTripMeters = route.outbound.distanceMeters + route.return.distanceMeters;
  const feePence = travelFee(roundTripMeters, config);
  const schedule = scheduleHome(arrival, duration, route, config);
  const availability = await getAvailableSlots(connection, {
    ...parameters,
    proposedSchedule: schedule
  });
  const slot = findSlot(availability.slots, appointmentValue);
  if (!slot?.available) {
    const message = slot?.reason === "off" ? "Arrival, 20-minute setup and treatment must fit within the barber's home-visit availability. Choose another arrival time." : "The barber is unavailable for the full journey and treatment. Choose another arrival time.";
    throw new BookingError(message, 409, "unavailable");
  }
  const servicePence = money(context.selectedService.price);
  return {
    context,
    enteredAddress,
    address: validateAddress(destination.address || enteredAddress),
    route,
    schedule,
    duration,
    servicePence,
    feePence,
    totalPence: servicePence + feePence,
    pricingSignature: pricingSignature(context, config),
    quotedAt: new Date()
  };
}
function quoteForBrowser(quote) {
  const formatTime = date => date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit"
  });
  return {
    address: quote.address,
    servicePrice: (quote.servicePence / 100).toFixed(2),
    travelFee: (quote.feePence / 100).toFixed(2),
    total: (quote.totalPence / 100).toFixed(2),
    outboundMiles: (quote.route.outbound.distanceMeters / 1609.344).toFixed(2),
    outboundMinutes: quote.route.outbound.durationMinutes,
    returnMiles: (quote.route.return.distanceMeters / 1609.344).toFixed(2),
    returnMinutes: quote.route.return.durationMinutes,
    roundTripMiles: ((quote.route.outbound.distanceMeters + quote.route.return.distanceMeters) / 1609.344).toFixed(2),
    serviceMinutes: quote.duration,
    setupMinutes: HOME_SETUP_MINUTES,
    treatmentStart: formatTime(quote.schedule.treatmentStart),
    departure: formatTime(quote.schedule.departure),
    arrival: formatTime(quote.schedule.arrival),
    completion: formatTime(quote.schedule.completion),
    returned: formatTime(quote.schedule.returned),
    reservedFrom: formatTime(quote.schedule.reservedStart),
    reservedUntil: formatTime(quote.schedule.reservedEnd)
  };
}
async function saveQuote(connection, {
  appointmentId,
  token,
  appointmentDate,
  duration,
  price,
  homeQuote = null
}) {
  const schedule = homeQuote?.schedule || {
    departure: appointmentDate,
    completion: addMinutes(appointmentDate, duration),
    returned: addMinutes(appointmentDate, duration),
    reservedStart: appointmentDate,
    reservedEnd: addMinutes(appointmentDate, duration)
  };
  const servicePence = homeQuote ? homeQuote.servicePence : money(price);
  const feePence = homeQuote?.feePence || 0;
  const route = homeQuote?.route;
  await connection.execute(`INSERT INTO appointment_quotes
      (appointment_id, booking_token_hash, booking_type, service_address, service_price,
       service_duration_minutes, outbound_distance_meters, outbound_duration_minutes,
       return_distance_meters, return_duration_minutes, round_trip_distance_meters,
       travel_fee, quoted_total, estimated_departure_at, estimated_completion_at,
       estimated_return_at, reserved_start, reserved_end, quoted_at, quote_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [appointmentId, crypto.createHash("sha256").update(token).digest("hex"), homeQuote ? "home" : "salon", homeQuote?.address || null, (servicePence / 100).toFixed(2), duration, route?.outbound.distanceMeters || 0, route?.outbound.durationMinutes || 0, route?.return.distanceMeters || 0, route?.return.durationMinutes || 0, route ? route.outbound.distanceMeters + route.return.distanceMeters : 0, (feePence / 100).toFixed(2), ((servicePence + feePence) / 100).toFixed(2), ...[schedule.departure, schedule.completion, schedule.returned, schedule.reservedStart, schedule.reservedEnd, homeQuote?.quotedAt || new Date()].map(toMysqlDateTime), homeQuote ? "distance-bands-setup20-v1" : "distance-bands-v1"]);
}

module.exports = {
  QUOTE_COLUMNS,
  QUOTE_LIFETIME_MS,
  prepareHomeQuote,
  quoteForBrowser,
  saveQuote,
  pricingSignature
};
