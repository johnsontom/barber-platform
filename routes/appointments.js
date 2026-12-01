"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  AppointmentController
} = require("../controllers/appointments-controller");
function createAppointmentRouter(options) {
  return new AppointmentController(options).router;
}

module.exports = createAppointmentRouter;
