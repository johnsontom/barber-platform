"use strict";

const Entity = require("../entity");
/** A customer's rating and comment about a salon. Database table: reviews. */
class SalonReview extends Entity {
  static table = "reviews";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "customer_id", "salon_id", "rating", "comment", "created_at"]);
  hasValidRating() {
    return Number.isInteger(Number(this.rating)) && Number(this.rating) >= 1 && Number(this.rating) <= 5;
  }
}

module.exports = SalonReview;
