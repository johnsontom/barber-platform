"use strict";

const Entity = require("../entity");
/** A salon listing, its owner, location, and home-service settings. Database table: salons. */
class Salon extends Entity {
  static table = "salons";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "owner_id", "category_slug", "name", "address", "city", "description", "latitude", "longitude", "home_service_settings", "cover_image", "status", "created_at"]);
  isActive() {
    return this.status === "active";
  }
  isOwnedBy(userId) {
    return this.owner_id != null && Number(this.owner_id) === Number(userId);
  }
  hasCoordinates() {
    return this.latitude != null && this.longitude != null && Number.isFinite(Number(this.latitude)) && Number.isFinite(Number(this.longitude)) && Number(this.latitude) >= -90 && Number(this.latitude) <= 90 && Number(this.longitude) >= -180 && Number(this.longitude) <= 180;
  }
  streetAddress() {
    return [this.address, this.city].filter(value => typeof value === "string" && value.trim()).map(value => value.trim()).join(", ");
  }
}

module.exports = Salon;
