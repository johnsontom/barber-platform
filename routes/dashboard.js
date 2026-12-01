"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  DashboardController
} = require("../controllers/dashboard-controller");
function createDashboardRouter(options) {
  return new DashboardController(options).router;
}

module.exports = createDashboardRouter;
