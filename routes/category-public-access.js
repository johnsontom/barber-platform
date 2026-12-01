"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  CategoryAccessController
} = require("../controllers/category-public-access-controller");
function createCategoryPublicAccessRouter(options) {
  return new CategoryAccessController(options).router;
}

module.exports = createCategoryPublicAccessRouter;
