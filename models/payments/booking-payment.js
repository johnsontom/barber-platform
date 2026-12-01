"use strict";

const Entity = require("../entity");
/** The separate platform fee checkout and its payment status. Database table: booking_payments. */
class BookingPayment extends Entity {
  static table = "booking_payments";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "appointment_id", "customer_id", "booking_type", "fee_pence", "currency", "settings_version", "status", "checkout_session_id", "payment_intent_id", "hold_expires_at", "paid_at", "failure_code", "created_at", "updated_at"]);
  isPaid() {
    return this.status === "paid";
  }
  feePounds() {
    return Number(this.fee_pence) / 100;
  }
}

module.exports = BookingPayment;
