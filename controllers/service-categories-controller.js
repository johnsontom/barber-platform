"use strict";

/** @file HTTP handlers and route registration for service categories. */
const express = require("express");
const {
  requireAdmin
} = require("../middleware/session-access");
const {
  csrf,
  formToken,
  writeLimit,
  audit,
  errorCode
} = require("../middleware/platform-security");
const {
  CategoryError,
  categories,
  categoryInput
} = require("../services/salons/category-service");
/** ServiceCategories HTTP controller. Request data stays local to each handler. */
class ServiceCategoriesController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool
  }) {
    this.getPool = getPool;
    this.render = this.render.bind(this);
    this.write = this.write.bind(this);
    this.useAdminCategories = this.useAdminCategories.bind(this);
    this.getAdminCategories = this.getAdminCategories.bind(this);
    this.postAdminCategories = this.postAdminCategories.bind(this);
    this.postAdminCategoriesBySlugEdit = this.postAdminCategoriesBySlugEdit.bind(this);
    this.postAdminCategoriesBySlugToggle = this.postAdminCategoriesBySlugToggle.bind(this);
    this.router = express.Router();
    this.limit = writeLimit();
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use("/admin/categories", requireAdmin, this.useAdminCategories);
    this.router.get("/admin/categories", this.getAdminCategories);
    this.router.post("/admin/categories", this.limit, csrf, this.postAdminCategories);
    this.router.post("/admin/categories/:slug/edit", this.limit, csrf, this.postAdminCategoriesBySlugEdit);
    this.router.post("/admin/categories/:slug/toggle", this.limit, csrf, this.postAdminCategoriesBySlugToggle);
  }


  /** Load this feature's form data and render its current selections and feedback. */
  async render(req, res, {
    status = 200,
    error = null
  } = {}) {
    const db = this.getPool();
    const [rows, [counts]] = await Promise.all([categories(db), db.execute("SELECT category_slug, COUNT(*) AS total FROM salons WHERE status <> 'deleted' GROUP BY category_slug")]);
    return res.status(status).render("admin-categories", {
      title: "Business categories | Barber Finder",
      user: req.session.user,
      platformToken: formToken(req),
      categories: rows.map(row => ({
        ...row,
        salonCount: Number(counts.find(count => count.category_slug === row.slug)?.total || 0)
      })),
      saved: req.query.saved === "1",
      error,
      form: error ? req.body : {}
    });
  }
  async write(req, res, action) {
    let db;
    try {
      const input = action === "toggle" ? null : categoryInput(req.body, {
        creating: action === "create"
      });
      if (action === "toggle" && !["0", "1"].includes(req.body.enabled)) throw new CategoryError("Choose enable or disable.");
      db = await this.getPool().getConnection();
      await db.beginTransaction();
      const slug = action === "create" ? input.slug : req.params.slug;
      if (action === "create") {
        await db.execute(`INSERT INTO service_categories (slug, name, staff_singular, staff_plural, description, enabled, sort_order)
          VALUES (?, ?, ?, ?, ?, 0, 100)`, [slug, input.name, input.staff_singular, input.staff_plural, input.description || null]);
      } else {
        const [[existing]] = await db.execute("SELECT slug FROM service_categories WHERE slug = ? FOR UPDATE", [slug]);
        if (!existing) throw new CategoryError("Category not found.", 404);
        if (action === "toggle") {
          await db.execute("UPDATE service_categories SET enabled = ? WHERE slug = ?", [Number(req.body.enabled), slug]);
        } else {
          await db.execute("UPDATE service_categories SET name = ?, staff_singular = ?, staff_plural = ?, description = ? WHERE slug = ?", [input.name, input.staff_singular, input.staff_plural, input.description || null, slug]);
        }
      }
      await audit(db, req.session.user.id, `category_${action}`, "service_category", slug, action === "toggle" ? req.body.enabled === "1" ? "Enabled" : "Disabled" : null);
      await db.commit();
      return res.redirect("/admin/categories?saved=1");
    } catch (error) {
      if (db) await db.rollback();
      if (error.code === "ER_DUP_ENTRY") error = new CategoryError("That category URL name already exists.");
      if (error instanceof CategoryError) return this.render(req, res, {
        status: error.status,
        error: error.message
      });
      console.error("Category update failed:", errorCode(error));
      return res.status(500).send("Unable to save the business category.");
    } finally {
      db?.release();
    }
  }


  /** USE /admin/categories. */
  useAdminCategories(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }


  /** GET /admin/categories. */
  async getAdminCategories(req, res) {
    try {
      return await this.render(req, res);
    } catch (error) {
      console.error("Category page failed:", errorCode(error));
      return res.status(500).send("Unable to load business categories.");
    }
  }


  /** POST /admin/categories. */
  postAdminCategories(req, res) {
    return this.write(req, res, "create");
  }


  /** POST /admin/categories/:slug/edit. */
  postAdminCategoriesBySlugEdit(req, res) {
    return this.write(req, res, "edit");
  }


  /** POST /admin/categories/:slug/toggle. */
  postAdminCategoriesBySlugToggle(req, res) {
    return this.write(req, res, "toggle");
  }
}

module.exports = {
  ServiceCategoriesController
};
