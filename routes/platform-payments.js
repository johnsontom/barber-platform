"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  PaymentController,
  webhookHandler
} = require("../controllers/platform-payments-controller");
function createPaymentRouter(options) {
  return new PaymentController(options).router;
}

module.exports = {
  createPaymentRouter,
  webhookHandler
};
