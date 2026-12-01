"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  HomeServiceController
} = require("../controllers/salon-home-service-controller");
function createHomeServiceRouter(options) {
  return new HomeServiceController(options).router;
}

module.exports = createHomeServiceRouter;
