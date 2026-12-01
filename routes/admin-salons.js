"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  AdminSalonsController
} = require("../controllers/admin-salons-controller");
function createAdminSalonsRouter(options) {
  return new AdminSalonsController(options).router;
}

module.exports = createAdminSalonsRouter;
