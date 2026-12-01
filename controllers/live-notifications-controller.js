"use strict";

/** @file HTTP handlers and route registration for live notifications. */
const express = require("express");
const {
  csrf,
  writeLimit,
  errorCode
} = require("../middleware/platform-security");
const {
  snapshot,
  readSelections,
  markViewed
} = require("../services/notifications/live-notification-service");
/** LiveNotifications HTTP controller. Request data stays local to each handler. */
class LiveNotificationsController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireLogin,
    requireBarber
  }) {
    this.getPool = getPool;
    this.requireLogin = requireLogin;
    this.requireBarber = requireBarber;
    this.useApiLiveNotifications = this.useApiLiveNotifications.bind(this);
    this.getApiLiveNotifications = this.getApiLiveNotifications.bind(this);
    this.postApiLiveNotificationsAppointmentsRead = this.postApiLiveNotificationsAppointmentsRead.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** USE /api/live-notifications. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use("/api/live-notifications", this.requireLogin, this.useApiLiveNotifications);
    this.router.get("/api/live-notifications", this.getApiLiveNotifications);
    this.router.post("/api/live-notifications/appointments/read", writeLimit(), csrf, this.postApiLiveNotificationsAppointmentsRead);
  }
  useApiLiveNotifications(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (req.session.user.role === "barber") return this.requireBarber(req, res, next);
    if (req.session.user.role !== "customer") return res.status(403).json({
      error: "Notifications are available to customers and salon managers."
    });
    return next();
  }


  /** GET /api/live-notifications. */
  async getApiLiveNotifications(req, res) {
    try {
      const value = req.query.visible_ids;
      if (value !== undefined && (typeof value !== "string" || !/^\d{1,10}(?:,\d{1,10}){0,49}$/.test(value))) return res.status(400).json({
        error: "Invalid appointment selection."
      });
      const ids = value ? Array.from(new Set(value.split(",").map(Number))) : [];
      if (ids.some(id => id < 1 || id > 4294967295)) return res.status(400).json({
        error: "Invalid appointment selection."
      });
      return res.json(await snapshot(this.getPool(), req.session.user, ids));
    } catch (error) {
      console.error("Live notifications failed:", errorCode(error));
      return res.status(500).json({
        error: "Unable to refresh notifications."
      });
    }
  }


  /** POST /api/live-notifications/appointments/read. */
  async postApiLiveNotificationsAppointmentsRead(req, res) {
    try {
      await markViewed(this.getPool(), req.session.user, readSelections(req.body));
      return res.json({
        ok: true
      });
    } catch (error) {
      if (error.status) return res.status(error.status).json({
        error: error.message
      });
      console.error("Notification acknowledgement failed:", errorCode(error));
      return res.status(500).json({
        error: "Unable to mark notifications as viewed."
      });
    }
  }
}

module.exports = {
  LiveNotificationsController
};
