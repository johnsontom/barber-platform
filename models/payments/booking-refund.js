"use strict";

const Entity = require("../entity");
/** A requested platform fee refund and its outcome. Database table: booking_refunds. */
class BookingRefund extends Entity {
  static table = "booking_refunds";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "payment_id", "status", "refund_pence", "attempt_number", "provider_refund_id", "failure_code", "requested_at", "refunded_at", "updated_at"]);
  isComplete() {
    return this.status === "succeeded";
  }
}

module.exports = BookingRefund;
