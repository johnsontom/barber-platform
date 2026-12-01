"use strict";

/** @file HTTP handlers and route registration for category public access. */
const express = require("express");

// Management and existing appointment history remain available while a category
// is disabled. Public profiles and new customer conversations are gated.
/** CategoryAccess HTTP controller. Request data stays local to each handler. */
class CategoryAccessController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool
  }) {
    this.getPool = getPool;
    this.gate = this.gate.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/salons/:id", this.gate);
    this.router.post("/salons/:id/reviews", this.gate);
    this.router.get(["/barbers/:id", "/barbers/:id/reviews"], this.gate);
    this.router.post("/barbers/:id/reviews", this.gate);
  }


  /** Reject unavailable public categories before profile or booking data is loaded. */
  async gate(req, res, next) {
    const id = Number(req.params.id);
    // Static manager routes such as /salons/manage and /salons/availability
    // must reach their own handlers rather than being treated as profile IDs.
    if (!/^\d+$/.test(req.params.id)) return next();
    if (!Number.isSafeInteger(id) || id < 1) return res.status(404).send("Profile not found.");
    try {
      const staff = req.path.startsWith("/barbers/");
      const [[row]] = await this.getPool().execute(staff ? `SELECT c.staff_singular, c.staff_plural, c.name AS category_name FROM salon_barbers b
            JOIN salons s ON s.id = b.salon_id JOIN service_categories c ON c.slug = s.category_slug
            WHERE b.id = ? AND s.status = 'active' AND c.enabled = 1` : `SELECT c.staff_singular, c.staff_plural, c.name AS category_name FROM salons s
            JOIN service_categories c ON c.slug = s.category_slug
            WHERE s.id = ? AND s.status = 'active' AND c.enabled = 1`, [id]);
      if (!row) return res.status(404).send("This profile is unavailable right now.");
      Object.assign(res.locals, row);
      res.set("Cache-Control", "no-store");
      return next();
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = {
  CategoryAccessController
};
