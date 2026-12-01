"use strict";

const Entity = require("../entity");
/** A customer booking and its lifecycle status. Database table: appointments. */
const {
  salonDirections
} = require("../../utils/salon-directions");
const {
  formatDateOnly,
  asDate,
  addMinutes,
  statusLabel,
  statusClass,
  bookingReference
} = require("../../services/bookings/appointment-service");
const CANCELLABLE_STATUSES = ["pending", "confirmed", "awaiting_payment"];
const sameDay = (first, second) => formatDateOnly(first) === formatDateOnly(second);
class Appointment extends Entity {
  static table = "appointments";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "customer_id", "salon_id", "service_id", "barber_id", "appointment_at", "status", "barber_email_sent_at", "barber_email_recipient", "notes", "created_at"]);
  isHomeVisit() {
    return this.booking_type === "home";
  }
  isOwnedBy(customerId) {
    return Number(this.customer_id) === Number(customerId);
  }

  /** Build the appointment card from saved pricing and local wall-clock times. */
  toView(now = new Date()) {
    const row = this;
    const startsAt = asDate(row.appointment_at);
    const duration = Number(row.saved_duration_minutes ?? row.duration_minutes) || 0;
    const homeVisit = row.booking_type === "home";
    const endsAt = homeVisit && row.estimated_completion_at ? asDate(row.estimated_completion_at) : addMinutes(startsAt, duration);
    const treatmentStartsAt = homeVisit ? addMinutes(endsAt, -duration) : startsAt;
    const setupMinutes = homeVisit ? Math.max(0, Math.round((treatmentStartsAt - startsAt) / 60000)) : 0;
    const price = row.quoted_total ?? row.service_price ?? row.price ?? 0;
    return {
      ...row,
      directions: salonDirections(row),
      homeVisit,
      bookingTypeLabel: homeVisit ? "Home visit" : "At the salon",
      servicePriceLabel: `£${Number(row.saved_service_price ?? row.service_price ?? 0).toFixed(2)}`,
      travelFeeLabel: `£${Number(row.travel_fee || 0).toFixed(2)}`,
      roundTripMiles: (Number(row.round_trip_distance_meters || 0) / 1609.344).toFixed(2),
      outboundMiles: (Number(row.outbound_distance_meters || 0) / 1609.344).toFixed(2),
      returnMiles: (Number(row.return_distance_meters || 0) / 1609.344).toFixed(2),
      departureTime: row.estimated_departure_at ? asDate(row.estimated_departure_at).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit"
      }) : null,
      returnTime: row.estimated_return_at ? asDate(row.estimated_return_at).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit"
      }) : null,
      startsAt,
      endsAt,
      duration,
      setupMinutes,
      treatmentStartTime: treatmentStartsAt.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit"
      }),
      when: startsAt.toLocaleString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      }),
      whenDay: startsAt.toLocaleString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      }),
      whenTime: startsAt.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit"
      }),
      endTime: endsAt.toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit"
      }),
      priceLabel: `£${Number(price).toFixed(2)}`,
      reference: bookingReference(row.id),
      statusLabel: statusLabel(row.status),
      statusClass: statusClass(row.status),
      canCancel: CANCELLABLE_STATUSES.includes(row.status) && startsAt > now,
      isToday: sameDay(startsAt, now)
    };
  }
}

module.exports = Appointment;
