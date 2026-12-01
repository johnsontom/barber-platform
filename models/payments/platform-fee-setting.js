"use strict";

const Entity = require("../entity");
/** The versioned platform fee rules for salon or home bookings. Database table: platform_fee_settings. */
class PlatformFeeSetting extends Entity {
  static table = "platform_fee_settings";
  static primaryKey = Object.freeze(["booking_type"]);
  static columns = Object.freeze(["booking_type", "enabled", "fee_mode", "fixed_pence", "percentage_basis_points", "version", "updated_by", "updated_at"]);
  isEnabled() {
    return Number(this.enabled) === 1;
  }
}

module.exports = PlatformFeeSetting;
