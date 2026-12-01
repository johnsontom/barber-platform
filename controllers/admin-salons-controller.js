"use strict";

/** @file HTTP handlers and route registration for admin salons. */
const express = require("express");
const {
  requireAdmin
} = require("../middleware/session-access");
const {
  positiveInteger,
  OPENING_HOURS_LABEL
} = require("../services/bookings/appointment-service");
const data = require("../services/admin/salon-report-service");
const {
  categories
} = require("../services/salons/category-service");
/** AdminSalons HTTP controller. Request data stays local to each handler. */
class AdminSalonsController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool
  }) {
    this.getPool = getPool;
    this.getAdminSalons = this.getAdminSalons.bind(this);
    this.getAdminSalonsById = this.getAdminSalonsById.bind(this);
    this.getAdminApplications = this.getAdminApplications.bind(this);
    this.router = express.Router();
    this.protectedPage = [requireAdmin, (req, res, next) => {
      res.set("Cache-Control", "no-store");
      next();
    }];
    this.registerRoutes();
  }


  /** GET /admin/salons. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/admin/salons", ...this.protectedPage, this.getAdminSalons);
    this.router.get("/admin/salons/:id", ...this.protectedPage, this.getAdminSalonsById);
    this.router.get("/admin/applications", ...this.protectedPage, this.getAdminApplications);
  }
  async getAdminSalons(req, res) {
    try {
      const filter = data.filters(req.query),
        db = this.getPool();
      const [listing, summary, [owners]] = await Promise.all([data.directory(db, filter, req.query), data.platformSummary(db), db.execute("SELECT id, full_name, email FROM users WHERE role = 'barber' AND approval_status = 'approved' ORDER BY full_name")]);
      res.render("admin-salons", {
        title: "Salon records | Barber Finder",
        ...listing,
        summary,
        owners,
        categories: await categories(db),
        money: data.money,
        date: data.date,
        periodLabel: data.periodLabel(filter),
        created: req.query.created === "1",
        pageUrl: page => data.url("/admin/salons", listing.state, {
          page
        }),
        salonUrl: id => data.url(`/admin/salons/${id}`, {
          start_date: filter.start_date,
          end_date: filter.end_date
        })
      });
    } catch (error) {
      if (error instanceof data.FilterError) return res.status(400).send(error.message);
      console.error("Admin salon directory error:", {
        code: error.code
      });
      res.status(500).send("Unable to load salon records.");
    }
  }


  /** GET /admin/salons/:id. */
  async getAdminSalonsById(req, res) {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).send("Invalid salon ID.");
    try {
      const filter = data.filters(req.query),
        db = this.getPool(),
        salon = await data.salonRecord(db, id);
      if (!salon) return res.status(404).send("Salon not found.");
      const [summary, results] = await Promise.all([data.salonSummary(db, id, filter), data.section(db, id, filter)]);
      const path = `/admin/salons/${id}`,
        dateState = {
          start_date: filter.start_date,
          end_date: filter.end_date
        };
      res.render("admin-salon-details", {
        title: `${salon.name} | Salon records`,
        salon,
        summary,
        results,
        state: filter,
        tabs: data.TABS,
        money: data.money,
        date: data.date,
        asset: data.asset,
        openingHours: OPENING_HOURS_LABEL,
        visits: data.visitSettings(salon),
        periodLabel: data.periodLabel(filter),
        tabUrl: tab => data.url(path, {
          ...dateState,
          tab
        }),
        pageUrl: (page, parameter = "page", anchor = "records") => data.url(path, filter, {
          [parameter]: page
        }, anchor),
        bookingUrl: changes => data.url(path, {
          ...dateState,
          tab: "bookings",
          ...changes
        }, {}, "records"),
        clearUrl: data.url(path, {
          ...dateState,
          tab: filter.tab
        }),
        formPath: path
      });
    } catch (error) {
      if (error instanceof data.FilterError) return res.status(400).send(error.message);
      console.error("Admin salon detail error:", {
        code: error.code
      });
      res.status(500).send("Unable to load salon data.");
    }
  }


  /** GET /admin/applications. */
  async getAdminApplications(req, res) {
    try {
      const q = data.text(req.query.q, "search term"),
        filter = data.filters(req.query),
        db = this.getPool();
      const conditions = ["role = 'barber'", "approval_status = 'pending'"],
        values = [];
      data.searchWhere(["full_name", "email", "CAST(id AS CHAR)"], q, conditions, values);
      const [results, [[count]]] = await Promise.all([data.paginate(db, "SELECT id, full_name, email, created_at", `FROM users WHERE ${conditions.join(" AND ")} ORDER BY created_at ASC, id ASC`, values, filter.page), db.execute("SELECT COUNT(*) AS total FROM users WHERE role = 'barber' AND approval_status = 'pending'")]);
      res.render("admin-applications", {
        title: "Owner applications | Barber Finder",
        applications: results.rows,
        results,
        pendingTotal: count.total,
        search: q,
        date: data.date,
        pageUrl: page => data.url("/admin/applications", {
          q
        }, {
          page
        })
      });
    } catch (error) {
      if (error instanceof data.FilterError) return res.status(400).send(error.message);
      console.error("Admin applications error:", {
        code: error.code
      });
      res.status(500).send("Unable to load owner applications.");
    }
  }
}

module.exports = {
  AdminSalonsController
};
