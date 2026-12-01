"use strict";

const Entity = require("../entity");
/** One provider attempt to complete a requested refund. Database table: booking_refund_attempts. */
class RefundAttempt extends Entity {
  static table = "booking_refund_attempts";
  static primaryKey = Object.freeze(["refund_id", "attempt_number"]);
  static columns = Object.freeze(["refund_id", "attempt_number", "provider_refund_id", "status", "failure_code", "created_at"]);
  isComplete() {
    return this.status === "succeeded";
  }
}

module.exports = RefundAttempt;
