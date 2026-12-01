"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  ServiceCategoriesController
} = require("../controllers/service-categories-controller");
function createServiceCategoriesRouter(options) {
  return new ServiceCategoriesController(options).router;
}

module.exports = createServiceCategoriesRouter;
