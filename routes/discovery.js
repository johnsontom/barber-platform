"use strict";

const express = require("express");
const IndexController = require("../controllers/index-controller");
function createDiscoveryRouter(options) {
  const router = express.Router();
  const controller = new IndexController(options);
  router.get("/", controller.show.bind(controller));
  router.get("/api/salons", controller.listSalons.bind(controller));
  return router;
}

module.exports = createDiscoveryRouter;
