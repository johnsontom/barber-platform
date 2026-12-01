"use strict";

const Entity = require("../entity");
/** The last appointment event a particular user has actually viewed. Database table: appointment_notification_reads. */
class AppointmentNotificationRead extends Entity {
  static table = "appointment_notification_reads";
  static primaryKey = Object.freeze(["user_id", "appointment_id"]);
  static columns = Object.freeze(["user_id", "appointment_id", "last_event_id"]);
  covers(eventId) {
    return Number(this.last_event_id) >= Number(eventId);
  }
}

module.exports = AppointmentNotificationRead;
