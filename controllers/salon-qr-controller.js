"use strict";

/** @file HTTP handlers and route registration for salon qr. */
const express = require("express");
const QRCode = require("qrcode");
const {
  salonQrInfo
} = require("../services/salons/salon-qr-service");
const qrOptions = {
  errorCorrectionLevel: "M",
  margin: 4,
  width: 1200,
  color: {
    dark: "#000000",
    light: "#ffffff"
  }
};
/** SalonQr HTTP controller. Request data stays local to each handler. */
class SalonQrController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireBarber,
    env = process.env
  }) {
    this.getPool = getPool;
    this.requireBarber = requireBarber;
    this.env = env;
    this.loadSalon = this.loadSalon.bind(this);
    this.getSalonsByIdQrPng = this.getSalonsByIdQrPng.bind(this);
    this.getSalonsByIdQrPrint = this.getSalonsByIdQrPrint.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/salons/:id/qr.png", this.requireBarber, this.loadSalon, this.getSalonsByIdQrPng);
    this.router.get("/salons/:id/qr/print", this.requireBarber, this.loadSalon, this.getSalonsByIdQrPrint);
  }


  /** Load a salon available to its approved owner before generating QR assets. */
  async loadSalon(req, res, next) {
    res.set("Cache-Control", "no-store");
    const id = Number(req.params.id);
    if (!/^\d+$/.test(req.params.id) || !Number.isSafeInteger(id) || id < 1) return res.status(400).send("Invalid salon ID.");
    try {
      const [[salon]] = await this.getPool().execute(`SELECT s.id, s.name, s.city, s.status, c.enabled AS category_enabled
        FROM salons s LEFT JOIN service_categories c ON c.slug = s.category_slug
        WHERE s.id = ? AND s.owner_id = ? LIMIT 1`, [id, req.session.user.id]);
      if (!salon) return res.status(404).send("Salon not found.");
      const qr = salonQrInfo(salon, req, this.env);
      if (!qr.published) return res.status(409).send(qr.notice);
      if (!qr.url) return res.status(503).send(qr.notice);
      res.locals.salon = salon;
      res.locals.qr = qr;
      return next();
    } catch (error) {
      console.error("Salon QR lookup failed:", {
        code: error.code
      });
      return res.status(500).send("Unable to load your salon QR code.");
    }
  }


  /** GET /salons/:id/qr.png. */
  async getSalonsByIdQrPng(req, res) {
    try {
      const png = await QRCode.toBuffer(res.locals.qr.url, qrOptions);
      res.type("png");
      if (req.query.download === "1") res.attachment(`barber-finder-salon-${res.locals.salon.id}-qr.png`);
      return res.send(png);
    } catch (error) {
      console.error("Salon QR generation failed:", {
        code: error.code
      });
      return res.status(500).send("Unable to generate your salon QR code.");
    }
  }


  /** GET /salons/:id/qr/print. */
  async getSalonsByIdQrPrint(req, res) {
    try {
      const qrImage = await QRCode.toDataURL(res.locals.qr.url, qrOptions);
      return res.render("salon-qr-print", {
        title: `${res.locals.salon.name} | Print QR poster`,
        qrImage
      });
    } catch (error) {
      console.error("Salon QR poster failed:", {
        code: error.code
      });
      return res.status(500).send("Unable to prepare your salon QR poster.");
    }
  }
}

module.exports = {
  SalonQrController
};
