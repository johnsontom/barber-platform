"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  BarberAppointmentEmailController,
  EMAIL_NOTICES
} = require("../controllers/barber-appointment-email-controller");
function createBarberAppointmentEmailRouter(options) {
  return new BarberAppointmentEmailController(options).router;
}

module.exports = {
  createBarberAppointmentEmailRouter,
  EMAIL_NOTICES
};
