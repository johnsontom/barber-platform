"use strict";

const Entity = require("../entity");
/** An already-processed payment provider event used for deduplication. Database table: payment_webhook_events. */
class PaymentWebhookEvent extends Entity {
  static table = "payment_webhook_events";
  static primaryKey = Object.freeze(["provider_event_id"]);
  static columns = Object.freeze(["provider_event_id", "event_type", "processed_at"]);
  hasBeenProcessed() {
    return Boolean(this.processed_at);
  }
}

module.exports = PaymentWebhookEvent;
