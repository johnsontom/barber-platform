"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  SalonManagementController
} = require("../controllers/salon-management-controller");
function createSalonManagementRouter(options) {
  return new SalonManagementController(options).router;
}

module.exports = createSalonManagementRouter;
