"use strict";

const Entity = require("../entity");
/** A home-visit treatment shift override for one calendar date. Database table: barber_home_availability_dates. */
class HomeDateAvailability extends Entity {
  static table = "barber_home_availability_dates";
  static primaryKey = Object.freeze(["barber_id", "availability_date"]);
  static columns = Object.freeze(["barber_id", "availability_date", "is_working", "start_time", "end_time"]);
  isWorking() {
    return Number(this.is_working) === 1;
  }
}

module.exports = HomeDateAvailability;
