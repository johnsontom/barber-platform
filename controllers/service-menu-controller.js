"use strict";

/** @file HTTP handlers and route registration for service menu. */
const express = require("express");
const {
  errorCode
} = require("../middleware/platform-security");
/** ServiceMenu HTTP controller. Request data stays local to each handler. */
class ServiceMenuController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireBarber
  }) {
    this.getPool = getPool;
    this.requireBarber = requireBarber;
    this.getSalonsServices = this.getSalonsServices.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** GET /salons/services. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/salons/services", this.requireBarber, this.getSalonsServices);
  }
  async getSalonsServices(req, res) {
    try {
      const [salons] = await this.getPool().execute(`SELECT id, name, city FROM salons
        WHERE owner_id = ? AND status = 'active' ORDER BY name ASC, id ASC`, [req.session.user.id]);
      res.set("Cache-Control", "no-store");
      if (salons.length === 1) return res.redirect(`/salons/${salons[0].id}/services`);
      return res.render("service-salons", {
        title: "Services offered | Barber Finder",
        user: req.session.user,
        salons
      });
    } catch (error) {
      console.error("Service menu error:", errorCode(error));
      return res.status(500).send("Unable to load your salon service menus.");
    }
  }
}

module.exports = {
  ServiceMenuController
};
