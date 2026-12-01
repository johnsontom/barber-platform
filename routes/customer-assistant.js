"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  CustomerAssistantController
} = require("../controllers/customer-assistant-controller");
function createCustomerAssistantRouter(options) {
  return new CustomerAssistantController(options).router;
}

module.exports = createCustomerAssistantRouter;
