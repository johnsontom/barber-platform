"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  CommunityController
} = require("../controllers/community-controller");
function createCommunityRouter(options) {
  return new CommunityController(options).router;
}

module.exports = createCommunityRouter;
