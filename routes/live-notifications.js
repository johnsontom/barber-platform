"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  LiveNotificationsController
} = require("../controllers/live-notifications-controller");
function createLiveNotificationsRouter(options) {
  return new LiveNotificationsController(options).router;
}

module.exports = createLiveNotificationsRouter;
