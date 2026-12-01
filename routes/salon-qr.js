"use strict";

/** Route factory kept stable for callers; handlers live in the feature controller. */
const {
  SalonQrController
} = require("../controllers/salon-qr-controller");
function createSalonQrRouter(options) {
  return new SalonQrController(options).router;
}

module.exports = createSalonQrRouter;
