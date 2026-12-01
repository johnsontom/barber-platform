"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  PasswordResetController
} = require("../controllers/password-reset-controller");
function createPasswordResetRouter(options) {
  return new PasswordResetController(options).router;
}

module.exports = createPasswordResetRouter;
