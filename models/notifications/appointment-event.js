"use strict";

const Entity = require("../entity");
/** A booking change committed with its appointment transaction. Database table: appointment_events. */
class AppointmentEvent extends Entity {
  static table = "appointment_events";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "appointment_id", "kind", "previous_status", "status", "created_at"]);
  belongsToAppointment(appointmentId) {
    return Number(this.appointment_id) === Number(appointmentId);
  }
}

module.exports = AppointmentEvent;
