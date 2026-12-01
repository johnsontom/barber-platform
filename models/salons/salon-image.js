"use strict";

const Entity = require("../entity");
/** A gallery image belonging to a salon. Database table: salon_images. */
class SalonImage extends Entity {
  static table = "salon_images";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "salon_id", "image_url", "created_at"]);
  belongsToSalon(salonId) {
    return Number(this.salon_id) === Number(salonId);
  }
}

module.exports = SalonImage;
