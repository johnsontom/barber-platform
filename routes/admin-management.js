"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  AdminManagementController
} = require("../controllers/admin-management-controller");
function createAdminManagementRouter(options) {
  return new AdminManagementController(options).router;
}

module.exports = createAdminManagementRouter;
