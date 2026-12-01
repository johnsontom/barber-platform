"use strict";

const Entity = require("../entity");
/** A private conversation between a customer and a salon. Database table: conversations. */
class Conversation extends Entity {
  static table = "conversations";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "salon_id", "customer_id", "created_at", "updated_at"]);
  belongsToCustomer(customerId) {
    return Number(this.customer_id) === Number(customerId);
  }
  belongsToSalon(salonId) {
    return Number(this.salon_id) === Number(salonId);
  }
}

module.exports = Conversation;
