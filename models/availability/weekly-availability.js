"use strict";

const Entity = require("../entity");
/** A recurring salon shift or day off. Database table: barber_weekly_availability. */
class WeeklyAvailability extends Entity {
  static table = "barber_weekly_availability";
  static primaryKey = Object.freeze(["barber_id", "weekday"]);
  static columns = Object.freeze(["barber_id", "weekday", "is_working", "start_time", "end_time"]);
  isWorking() {
    return Number(this.is_working) === 1;
  }
}

module.exports = WeeklyAvailability;
