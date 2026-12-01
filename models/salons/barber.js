"use strict";

const Entity = require("../entity");
/** A staff profile attached to one salon. Database table: salon_barbers. */
class Barber extends Entity {
  static table = "salon_barbers";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "salon_id", "full_name", "speciality", "email", "bio", "profile_image", "created_at"]);
  belongsToSalon(salonId) {
    return Number(this.salon_id) === Number(salonId);
  }
}

module.exports = Barber;
