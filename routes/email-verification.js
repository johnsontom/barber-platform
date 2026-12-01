"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  EmailVerificationController
} = require("../controllers/email-verification-controller");
function createEmailVerificationRouter(options) {
  return new EmailVerificationController(options).router;
}

module.exports = createEmailVerificationRouter;
