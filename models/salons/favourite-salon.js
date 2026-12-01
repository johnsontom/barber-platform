"use strict";

const Entity = require("../entity");

/** One customer saving one salon. The two IDs together are its identity. */
class FavouriteSalon extends Entity {
  static table = "favourite_salons";
  static primaryKey = Object.freeze(["customer_id", "salon_id"]);
  static columns = Object.freeze(["customer_id", "salon_id", "created_at"]);

  /** Entity behaviour: does this saved salon belong to this customer? */
  belongsToCustomer(customerId) {
    return Number(this.customer_id) === Number(customerId);
  }
}

module.exports = FavouriteSalon;
