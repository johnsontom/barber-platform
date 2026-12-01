"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  BarberTeamController
} = require("../controllers/barber-team-controller");
function createBarberTeamRouter(options) {
  return new BarberTeamController(options).router;
}

module.exports = createBarberTeamRouter;
