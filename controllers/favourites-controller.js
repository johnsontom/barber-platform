"use strict";

const express = require("express");
const FavouriteSalon = require("../models/salons/favourite-salon");
const FavouriteSalonRepository = require("../repositories/favourite-salon-repository");
const { requireLogin } = require("../middleware/session-access");
const { formToken, csrf, writeLimit, errorCode } = require("../middleware/platform-security");

/** Handle browser requests; the repository owns the SQL and the entity owns data. */
class FavouritesController {
  constructor({ getPool, repository = new FavouriteSalonRepository({ getPool }) }) {
    this.favourites = repository;
    this.requireCustomer = this.requireCustomer.bind(this);
    this.list = this.list.bind(this);
    this.save = this.save.bind(this);
    this.remove = this.remove.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }

  /** GET reads a page; POST changes the customer's saved favourites. */
  registerRoutes() {
    const writes = [requireLogin, this.requireCustomer, csrf, writeLimit()];
    this.router.get("/favourites", requireLogin, this.requireCustomer, this.list);
    this.router.post("/salons/:id/favourite", ...writes, this.save);
    this.router.post("/salons/:id/favourite/remove", ...writes, this.remove);
  }

  requireCustomer(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (req.session.user.role !== "customer") {
      return res.status(403).send("Only customer accounts can save favourite salons.");
    }
    return next();
  }

  /** Trust the signed-in customer ID, not a customer ID submitted by the browser. */
  fromRequest(req) {
    const salonId = Number(req.params.id);
    if (!/^[1-9]\d{0,9}$/.test(req.params.id) || salonId > 4294967295) return null;
    return new FavouriteSalon({ customer_id: req.session.user.id, salon_id: salonId });
  }

  /** GET /favourites: read entities, then give them to the Pug page. */
  async list(req, res) {
    try {
      const favourites = await this.favourites.listForCustomer(req.session.user.id);
      return res.render("favourites", {
        title: "My favourite salons | Barber Finder",
        user: req.session.user,
        favourites,
        platformToken: formToken(req),
        notice: req.query.saved === "1" ? "Salon saved to your favourites."
          : req.query.removed === "1" ? "Salon removed from your favourites." : null
      });
    } catch (error) {
      console.error("Favourite salons loading failed:", { code: errorCode(error) });
      return res.status(503).send("Unable to load your favourite salons. Please try again.");
    }
  }

  /** POST /salons/:id/favourite: create an entity, save it, then redirect to GET. */
  async save(req, res) {
    const favourite = this.fromRequest(req);
    if (!favourite) return res.status(400).send("Choose a valid salon.");
    try {
      const saved = await this.favourites.save(favourite);
      if (!saved) return res.status(404).send("This salon is unavailable right now.");
      return res.redirect(303, "/favourites?saved=1");
    } catch (error) {
      console.error("Favourite salon saving failed:", { code: errorCode(error) });
      return res.status(503).send("Unable to save this salon. Please try again.");
    }
  }

  /** POST /salons/:id/favourite/remove: remove only the signed-in customer's row. */
  async remove(req, res) {
    const favourite = this.fromRequest(req);
    if (!favourite) return res.status(400).send("Choose a valid salon.");
    try {
      await this.favourites.remove(favourite);
      return res.redirect(303, "/favourites?removed=1");
    } catch (error) {
      console.error("Favourite salon removal failed:", { code: errorCode(error) });
      return res.status(503).send("Unable to remove this salon. Please try again.");
    }
  }
}

module.exports = FavouritesController;
