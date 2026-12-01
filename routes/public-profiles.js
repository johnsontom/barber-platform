"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  PublicProfilesController
} = require("../controllers/public-profiles-controller");
function createPublicProfilesRouter(options) {
  return new PublicProfilesController(options).router;
}

module.exports = createPublicProfilesRouter;
