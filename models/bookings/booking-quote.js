"use strict";

const Entity = require("../entity");
/** The saved treatment, travel, and scheduling snapshot for a booking. Database table: appointment_quotes. */
class BookingQuote extends Entity {
  static table = "appointment_quotes";
  static primaryKey = Object.freeze(["appointment_id"]);
  static columns = Object.freeze(["appointment_id", "booking_token_hash", "booking_type", "service_address", "service_price", "service_duration_minutes", "outbound_distance_meters", "outbound_duration_minutes", "return_distance_meters", "return_duration_minutes", "round_trip_distance_meters", "travel_fee", "quoted_total", "estimated_departure_at", "estimated_completion_at", "estimated_return_at", "reserved_start", "reserved_end", "quoted_at", "quote_version"]);
  isHomeVisit() {
    return this.booking_type === "home";
  }
  totalPence() {
    return Math.round(Number(this.quoted_total) * 100);
  }
}

module.exports = BookingQuote;
