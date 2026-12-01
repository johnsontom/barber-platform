"use strict";

const Entity = require("../entity");
/** A recurring home-visit treatment shift, independent of salon opening hours. Database table: barber_home_weekly_availability. */
class HomeWeeklyAvailability extends Entity {
  static table = "barber_home_weekly_availability";
  static primaryKey = Object.freeze(["barber_id", "weekday"]);
  static columns = Object.freeze(["barber_id", "weekday", "is_working", "start_time", "end_time"]);
  isWorking() {
    return Number(this.is_working) === 1;
  }
}

module.exports = HomeWeeklyAvailability;
