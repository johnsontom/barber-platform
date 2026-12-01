"use strict";

/** @file HTTP handlers and route registration for salon home service. */
const crypto = require("crypto");
const express = require("express");
const {
  BookingError,
  homeConfig
} = require("../services/bookings/home-visit-service");
const {
  positiveInteger
} = require("../services/bookings/appointment-service");
const {
  validateHomeSettings
} = require("../services/salons/home-service-settings");
/** HomeService HTTP controller. Request data stays local to each handler. */
class HomeServiceController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireBarber,
    env = process.env
  }) {
    this.getPool = getPool;
    this.requireBarber = requireBarber;
    this.env = env;
    this.render = this.render.bind(this);
    this.failure = this.failure.bind(this);
    this.useMiddleware = this.useMiddleware.bind(this);
    this.getSalonsHomeService = this.getSalonsHomeService.bind(this);
    this.postSalonsBySalonIdHomeService = this.postSalonsBySalonIdHomeService.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use(["/salons/home-service", "/salons/:salonId/home-service"], this.requireBarber, this.useMiddleware);
    this.router.get("/salons/home-service", this.getSalonsHomeService);
    this.router.post("/salons/:salonId/home-service", this.postSalonsBySalonIdHomeService);
  }


  /** Load this feature's form data and render its current selections and feedback. */
  async render(req, res, {
    salonId,
    status = 200,
    error = null,
    submitted = null
  } = {}) {
    const [salons] = await this.getPool().execute(`SELECT id, name, address, city, status, home_service_settings
       FROM salons WHERE owner_id = ? ORDER BY name`, [req.session.user.id]);
    const salon = salonId ? salons.find(item => Number(item.id) === salonId) : salons[0];
    if (salonId && !salon) throw new BookingError("Salon not found in your account.", 404);
    const config = salon ? homeConfig(salon, this.env) : null;
    req.session.homeSettingsToken ||= crypto.randomBytes(32).toString("hex");
    return res.status(status).render("manage-home-service", {
      title: "Home visit area",
      salons,
      salon,
      config,
      homeSettingsToken: req.session.homeSettingsToken,
      globalEnabled: this.env.HOME_SERVICE_ENABLED === "true",
      error,
      saved: !error && req.query.saved === "1",
      settings: submitted || (config ? {
        home_enabled: config.acceptingHomeVisits ? "1" : "0",
        max_round_trip_miles: config.maxRoundTripMiles,
        bands: config.bands.map(band => ({
          upToMiles: band.upToMiles,
          fee: (band.feePence / 100).toFixed(2)
        }))
      } : {})
    });
  }


  /** Present validation errors clearly and handle unavailable data without exposing internals. */
  failure(res, error) {
    if (error instanceof BookingError) return res.status(error.status).send(error.message);
    console.error("Salon home-visit settings error:", {
      code: error.code
    });
    return res.status(503).send("Unable to load or save home-visit settings. Please try again.");
  }


  /** USE middleware. */
  useMiddleware(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }


  /** GET /salons/home-service. */
  async getSalonsHomeService(req, res) {
    try {
      const salonId = req.query.salon_id === undefined ? null : positiveInteger(req.query.salon_id);
      if (req.query.salon_id !== undefined && !salonId) throw new BookingError("Choose a valid salon.");
      return await this.render(req, res, {
        salonId
      });
    } catch (error) {
      return this.failure(res, error);
    }
  }


  /** POST /salons/:salonId/home-service. */
  async postSalonsBySalonIdHomeService(req, res) {
    const salonId = positiveInteger(req.params.salonId);
    if (!salonId) return res.status(400).send("Choose a valid salon.");
    if (!req.session.homeSettingsToken || typeof req.body.home_settings_token !== "string" || req.body.home_settings_token !== req.session.homeSettingsToken) {
      return res.status(403).send("Your home-visit settings form has expired. Reload the page and try again.");
    }
    try {
      let settings;
      try {
        settings = validateHomeSettings(req.body);
      } catch (error) {
        if (!(error instanceof BookingError)) throw error;
        return await this.render(req, res, {
          salonId,
          status: error.status,
          error: error.message,
          submitted: {
            home_enabled: req.body.home_enabled,
            max_round_trip_miles: req.body.max_round_trip_miles,
            bands: Array.isArray(req.body.bands) ? req.body.bands.slice(0, 20).map(row => ({
              upToMiles: typeof row?.upToMiles === "string" ? row.upToMiles : "",
              fee: typeof row?.fee === "string" ? row.fee : ""
            })) : []
          }
        });
      }
      // One guarded update also takes the salon row lock used by booking
      // revalidation, so coverage cannot change during a booking commit.
      const [result] = await this.getPool().execute(`UPDATE salons SET home_service_settings = ? WHERE id = ? AND owner_id = ?`, [JSON.stringify(settings), salonId, req.session.user.id]);
      if (!result.affectedRows) throw new BookingError("Salon not found in your account.", 404);
      return res.redirect(`/salons/home-service?salon_id=${salonId}&saved=1`);
    } catch (error) {
      return this.failure(res, error);
    }
  }
}

module.exports = {
  HomeServiceController
};
