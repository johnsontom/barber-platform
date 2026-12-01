"use strict";

const Entity = require("../entity");
/** A salon shift override for a particular calendar date. Database table: barber_availability_dates. */
class DateAvailability extends Entity {
  static table = "barber_availability_dates";
  static primaryKey = Object.freeze(["barber_id", "availability_date"]);
  static columns = Object.freeze(["barber_id", "availability_date", "is_working", "start_time", "end_time"]);
  isWorking() {
    return Number(this.is_working) === 1;
  }
}

module.exports = DateAvailability;
