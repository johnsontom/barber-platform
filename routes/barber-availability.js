"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  AvailabilityController
} = require("../controllers/barber-availability-controller");
function createAvailabilityRouter(options) {
  return new AvailabilityController(options).router;
}

module.exports = createAvailabilityRouter;
