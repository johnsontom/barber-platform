"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  MessagesController,
  loadInbox
} = require("../controllers/messages-controller");
function createMessagesRouter(options) {
  return new MessagesController(options).router;
}

module.exports = createMessagesRouter;
module.exports.loadInbox = loadInbox;
