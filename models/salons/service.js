"use strict";

const Entity = require("../entity");
/** A treatment, its price, and its duration. Database table: services. */
class Service extends Entity {
  static table = "services";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "salon_id", "name", "description", "price", "duration_minutes", "image_url", "created_at"]);
  belongsToSalon(salonId) {
    return Number(this.salon_id) === Number(salonId);
  }
  pricePence() {
    return Math.round(Number(this.price) * 100);
  }
  durationMinutes() {
    return Number(this.duration_minutes);
  }
}

module.exports = Service;
