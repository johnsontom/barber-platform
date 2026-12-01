"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  PlatformAdminController,
  ChatGuardController
} = require("../controllers/platform-admin-controller");
function createPlatformAdminRouter(options) {
  return new PlatformAdminController(options).router;
}
function createChatGuardPublicRouter(options) {
  return new ChatGuardController(options).router;
}

module.exports = {
  createPlatformAdminRouter,
  createChatGuardPublicRouter
};
