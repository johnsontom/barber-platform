"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  ServiceMenuController
} = require("../controllers/service-menu-controller");
function createServiceMenuRouter(options) {
  return new ServiceMenuController(options).router;
}

module.exports = createServiceMenuRouter;
