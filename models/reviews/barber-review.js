"use strict";

const Entity = require("../entity");
/** A customer's rating and comment about a staff member. Database table: barber_reviews. */
class BarberReview extends Entity {
  static table = "barber_reviews";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "barber_id", "customer_id", "rating", "comment", "created_at"]);
  hasValidRating() {
    return Number.isInteger(Number(this.rating)) && Number(this.rating) >= 1 && Number(this.rating) <= 5;
  }
}

module.exports = BarberReview;
