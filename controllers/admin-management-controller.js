"use strict";

/** @file HTTP handlers and route registration for admin management. */
const express = require("express");
const {
  csrf
} = require("../middleware/platform-security");
const {
  categories,
  selectCategory,
  CategoryError
} = require("../services/salons/category-service");
/** AdminManagement HTTP controller. Request data stays local to each handler. */
class AdminManagementController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    requireAdmin,
    getPool
  }) {
    this.requireAdmin = requireAdmin;
    this.getPool = getPool;
    this.getAdmin = this.getAdmin.bind(this);
    this.postAdminSalonsByIdStatus = this.postAdminSalonsByIdStatus.bind(this);
    this.postAdminSalonsByIdDelete = this.postAdminSalonsByIdDelete.bind(this);
    this.getAdminAnalytics = this.getAdminAnalytics.bind(this);
    this.postAdminSalons = this.postAdminSalons.bind(this);
    this.getAdminSalonsByIdEdit = this.getAdminSalonsByIdEdit.bind(this);
    this.postAdminSalonsByIdEdit = this.postAdminSalonsByIdEdit.bind(this);
    this.postAdminApplicationsByIdApprove = this.postAdminApplicationsByIdApprove.bind(this);
    this.postAdminApplicationsByIdReject = this.postAdminApplicationsByIdReject.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** GET /admin. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/admin", this.requireAdmin, this.getAdmin);

    // Ban, suspend, or restore a salon.
    // Ban, suspend, or restore a salon.
    this.router.post("/admin/salons/:id/status", this.requireAdmin, this.postAdminSalonsByIdStatus);

    // Soft-delete a salon, retaining its booking and review history.
    // Soft-delete a salon, retaining its booking and review history.
    this.router.post("/admin/salons/:id/delete", this.requireAdmin, this.postAdminSalonsByIdDelete);
    this.router.get("/admin/analytics", this.requireAdmin, this.getAdminAnalytics);

    // Only admin can create salon listings and assign approved owners.
    // Only admin can create salon listings and assign approved owners.
    this.router.post("/admin/salons", this.requireAdmin, csrf, this.postAdminSalons);

    // Admin can edit any salon and reassign its owner.
    // Admin can edit any salon and reassign its owner.
    this.router.get("/admin/salons/:id/edit", this.requireAdmin, this.getAdminSalonsByIdEdit);
    this.router.post("/admin/salons/:id/edit", this.requireAdmin, csrf, this.postAdminSalonsByIdEdit);
    this.router.post("/admin/applications/:id/approve", this.requireAdmin, this.postAdminApplicationsByIdApprove);
    this.router.post("/admin/applications/:id/reject", this.requireAdmin, this.postAdminApplicationsByIdReject);

    // Superseded by routes/appointments.js. Kept disabled so there is only one
    // live implementation of the appointment workflow.
  }
  getAdmin(req, res) {
    res.redirect("/admin/salons");
  }


  /** POST /admin/salons/:id/status. */
  async postAdminSalonsByIdStatus(req, res) {
    try {
      const id = Number(req.params.id);
      const status = String(req.body.status || "");
      const allowedStatuses = ["active", "suspended", "banned", "deleted"];
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).send("Invalid salon ID.");
      }
      if (!allowedStatuses.includes(status)) {
        return res.status(400).send("Invalid salon status.");
      }
      const db = this.getPool();
      const [result] = await db.execute("UPDATE salons SET status = ? WHERE id = ?", [status, id]);
      if (!result.affectedRows) {
        const [existing] = await db.execute("SELECT id FROM salons WHERE id = ?", [id]);
        if (!existing.length) {
          return res.status(404).send("Salon not found.");
        }
      }
      console.log(`Admin ${req.session.user.id} changed salon ${id} to ${status}`);
      res.redirect("/admin/salons");
    } catch (error) {
      console.error("Admin salon status error:", error);
      res.status(500).send("Unable to change salon status. Check the database migration.");
    }
  }


  /** POST /admin/salons/:id/delete. */
  async postAdminSalonsByIdDelete(req, res) {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).send("Invalid salon ID.");
      }
      const db = this.getPool();
      const [result] = await db.execute("UPDATE salons SET status = 'deleted' WHERE id = ?", [id]);
      if (!result.affectedRows) {
        const [existing] = await db.execute("SELECT id FROM salons WHERE id = ?", [id]);
        if (!existing.length) {
          return res.status(404).send("Salon not found.");
        }
      }
      res.redirect("/admin/salons");
    } catch (error) {
      console.error("Admin salon delete error:", error);
      res.status(500).send("Unable to remove salon. Check the database migration.");
    }
  }


  /** GET /admin/analytics. */
  async getAdminAnalytics(req, res) {
    try {
      const db = this.getPool();
      const formatDate = date => {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, "0");
        const d = String(date.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
      };
      const parseDate = value => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
        const date = new Date(`${value}T00:00:00`);
        return !Number.isNaN(date.getTime()) && formatDate(date) === value ? date : null;
      };
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      let period = String(req.query.period || "month");
      if (!["week", "month", "year", "custom"].includes(period)) {
        period = "month";
      }
      let start;
      let end;
      if (period === "week") {
        start = new Date(today);
        start.setDate(start.getDate() - (start.getDay() + 6) % 7);
        end = new Date(start);
        end.setDate(end.getDate() + 7);
      } else if (period === "year") {
        start = new Date(today.getFullYear(), 0, 1);
        end = new Date(today.getFullYear() + 1, 0, 1);
      } else if (period === "custom") {
        start = parseDate(String(req.query.start_date || ""));
        const customEnd = parseDate(String(req.query.end_date || ""));
        if (!start || !customEnd || start > customEnd) {
          return res.status(400).send("Choose valid custom start and end dates.");
        }
        const days = (customEnd - start) / 86400000;
        if (days > 366) {
          return res.status(400).send("Custom reports cannot exceed 367 calendar days.");
        }
        end = new Date(customEnd);
        end.setDate(end.getDate() + 1);
      } else {
        start = new Date(today.getFullYear(), today.getMonth(), 1);
        end = new Date(today.getFullYear(), today.getMonth() + 1, 1);
      }
      const startDate = formatDate(start);
      const endDate = formatDate(end);
      const dateParams = [startDate, endDate];
      const [[accountStats]] = await db.execute(`
      SELECT
        COUNT(*) AS totalUsers,
        COALESCE(SUM(role = 'customer'), 0) AS customers,
        COALESCE(SUM(
          role = 'barber' AND approval_status = 'approved'
        ), 0) AS approvedOwners,
        COALESCE(SUM(
          role = 'barber' AND approval_status = 'pending'
        ), 0) AS pendingOwners
      FROM users
    `);
      const [[salonStats]] = await db.execute(`
      SELECT COUNT(*) AS totalSalons
      FROM salons
    `);
      const [[bookingStats]] = await db.execute(`SELECT
         COUNT(*) AS totalBookings,
         COALESCE(SUM(a.status = 'completed'), 0) AS completedBookings,
         COALESCE(SUM(a.status = 'pending'), 0) AS pendingBookings,
         COALESCE(SUM(a.status = 'cancelled'), 0) AS cancelledBookings,
         COALESCE(SUM(
           CASE WHEN a.status = 'completed' THEN COALESCE(q.quoted_total, sv.price) ELSE 0 END
         ), 0) AS completedValue
       FROM appointments a
       JOIN services sv ON sv.id = a.service_id
       LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
       WHERE a.appointment_at >= ? AND a.appointment_at < ?`, dateParams);
      const [[reviewStats]] = await db.execute(`SELECT
         AVG(r.rating) AS averageRating,
         COUNT(*) AS reviewCount
       FROM reviews r
       WHERE r.created_at >= ? AND r.created_at < ?`, dateParams);
      const [salonRows] = await db.execute(`SELECT
         s.id,
         s.name,
         s.city,
         u.full_name AS owner_name,
         COUNT(a.id) AS bookings,
         COALESCE(SUM(a.status = 'completed'), 0) AS completedBookings,
         COALESCE(SUM(a.status = 'pending'), 0) AS pendingBookings,
         COALESCE(SUM(
           CASE WHEN a.status = 'completed' THEN COALESCE(q.quoted_total, sv.price) ELSE 0 END
         ), 0) AS completedValue,
         rv.averageRating,
         COALESCE(rv.reviewCount, 0) AS reviewCount
       FROM salons s
       LEFT JOIN users u ON u.id = s.owner_id
       LEFT JOIN appointments a
         ON a.salon_id = s.id
         AND a.appointment_at >= ?
         AND a.appointment_at < ?
       LEFT JOIN services sv ON sv.id = a.service_id
       LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
       LEFT JOIN (
         SELECT
           salon_id,
           AVG(rating) AS averageRating,
           COUNT(*) AS reviewCount
         FROM reviews
         WHERE created_at >= ? AND created_at < ?
         GROUP BY salon_id
       ) rv ON rv.salon_id = s.id
       GROUP BY
         s.id, s.name, s.city, u.full_name,
         rv.averageRating, rv.reviewCount
       ORDER BY completedValue DESC, bookings DESC, s.name ASC`, [...dateParams, ...dateParams]);
      const salons = salonRows.map(salon => ({
        ...salon,
        bookings: Number(salon.bookings) || 0,
        completedBookings: Number(salon.completedBookings) || 0,
        pendingBookings: Number(salon.pendingBookings) || 0,
        completedValue: Number(salon.completedValue) || 0,
        averageRating: salon.averageRating === null ? null : Number(salon.averageRating),
        reviewCount: Number(salon.reviewCount) || 0
      }));
      const daily = period === "week" || period === "custom";
      const groupKey = daily ? "DATE(a.appointment_at)" : "DATE_FORMAT(a.appointment_at, '%Y-%m')";
      const groupLabel = daily ? "DATE_FORMAT(a.appointment_at, '%d %b %Y')" : "DATE_FORMAT(a.appointment_at, '%b %Y')";
      const [trendRows] = await db.execute(`SELECT
         ${groupKey} AS periodKey,
         ${groupLabel} AS periodLabel,
         COUNT(*) AS bookings,
         COALESCE(SUM(
           CASE WHEN a.status = 'completed' THEN COALESCE(q.quoted_total, sv.price) ELSE 0 END
         ), 0) AS completedValue
       FROM appointments a
       JOIN services sv ON sv.id = a.service_id
       LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
       WHERE a.appointment_at >= ? AND a.appointment_at < ?
       GROUP BY periodKey, periodLabel
       ORDER BY periodKey`, dateParams);
      const trend = trendRows.map(row => ({
        label: row.periodLabel,
        bookings: Number(row.bookings) || 0,
        completedValue: Number(row.completedValue) || 0
      }));
      const maxTrendBookings = Math.max(1, ...trend.map(row => row.bookings));
      const [serviceRows] = await db.execute(`SELECT
         sv.id,
         sv.name AS service_name,
         s.name AS salon_name,
         s.city,
         COUNT(a.id) AS bookings,
         COALESCE(SUM(
           CASE WHEN a.status = 'completed' THEN COALESCE(q.quoted_total, sv.price) ELSE 0 END
         ), 0) AS completedValue
       FROM appointments a
       JOIN services sv ON sv.id = a.service_id
       LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
       JOIN salons s ON s.id = a.salon_id
       WHERE a.appointment_at >= ? AND a.appointment_at < ?
       GROUP BY sv.id, sv.name, s.name, s.city
       ORDER BY bookings DESC, completedValue DESC
       LIMIT 20`, dateParams);
      const popularServices = serviceRows.map(row => ({
        id: row.id,
        name: row.service_name,
        salonName: row.salon_name,
        city: row.city,
        bookings: Number(row.bookings) || 0,
        completedValue: Number(row.completedValue) || 0
      }));

      // RECENT ACTIVITY SEARCH
      // Search terms search all appointment dates.
      // An empty search shows appointments in the selected reporting period.
      const activitySearch = String(req.query.activity_search || "").trim().slice(0, 100);
      const requestedPage = Number.parseInt(String(req.query.activity_page || "1"), 10);
      const activityPage = Number.isInteger(requestedPage) ? Math.max(1, requestedPage) : 1;
      const activityPageSize = 10;
      const activityConditions = [];
      const activityParams = [];
      if (!activitySearch) {
        activityConditions.push("a.appointment_at >= ?", "a.appointment_at < ?");
        activityParams.push(startDate, endDate);
      } else {
        const term = `%${activitySearch}%`;
        activityConditions.push(`(
        c.full_name LIKE ?
        OR c.email LIKE ?
        OR s.name LIKE ?
        OR s.city LIKE ?
        OR sv.name LIKE ?
        OR a.status LIKE ?
        OR DATE_FORMAT(
          a.appointment_at, '%d %b %Y %H:%i'
        ) LIKE ?
        OR CAST(a.id AS CHAR) LIKE ?
      )`);
        activityParams.push(term, term, term, term, term, term, term, term);
      }
      const activityWhere = activityConditions.join(" AND ");
      const [[activityCountRow]] = await db.execute(`SELECT COUNT(*) AS total
       FROM appointments a
       LEFT JOIN users c ON c.id = a.customer_id
       LEFT JOIN salons s ON s.id = a.salon_id
       LEFT JOIN services sv ON sv.id = a.service_id
       LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
       WHERE ${activityWhere}`, activityParams);
      const activityTotal = Number(activityCountRow.total) || 0;
      const activityPageCount = Math.max(1, Math.ceil(activityTotal / activityPageSize));
      const safeActivityPage = Math.min(activityPage, activityPageCount);
      const activityOffset = (safeActivityPage - 1) * activityPageSize;
      const [recentAppointments] = await db.execute(`SELECT
         a.id,
         a.appointment_at,
         a.status,
         c.full_name AS customer_name,
         s.name AS salon_name,
         sv.name AS service_name,
         COALESCE(q.quoted_total, sv.price) AS service_price
       FROM appointments a
       LEFT JOIN users c ON c.id = a.customer_id
       LEFT JOIN salons s ON s.id = a.salon_id
       LEFT JOIN services sv ON sv.id = a.service_id
       LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
       WHERE ${activityWhere}
       ORDER BY a.appointment_at DESC, a.id DESC
       LIMIT ? OFFSET ?`, [...activityParams, activityPageSize, activityOffset]);

      // Return search results directly to the browser for live searching.
      if (req.query.live === "1") {
        return res.json({
          appointments: recentAppointments.map(appointment => ({
            id: appointment.id,
            customer_name: appointment.customer_name || "Unknown customer",
            salon_name: appointment.salon_name || "Unknown salon",
            service_name: appointment.service_name || "Unknown service",
            appointment_at: appointment.appointment_at,
            status: appointment.status,
            service_price: Number(appointment.service_price) || 0
          })),
          total: activityTotal,
          page: safeActivityPage,
          pageCount: activityPageCount
        });
      }
      res.render("admin-analytics", {
        title: "Admin Analytics | Barber Finder",
        period,
        startDate,
        endDate,
        accountStats,
        salonStats,
        bookingStats,
        reviewStats,
        salons,
        trend,
        maxTrendBookings,
        popularServices,
        recentAppointments,
        activitySearch,
        activityPage: safeActivityPage,
        activityPageCount,
        activityTotal
      });
    } catch (error) {
      console.error("Admin analytics error:", error);
      res.status(500).send("Unable to load platform analytics.");
    }
  }


  /** POST /admin/salons. */
  async postAdminSalons(req, res) {
    try {
      const name = String(req.body.name || "").trim();
      const address = String(req.body.address || "").trim();
      const city = String(req.body.city || "").trim();
      const description = String(req.body.description || "").trim();
      const ownerId = Number(req.body.owner_id);
      if (!name || name.length > 150 || !address || address.length > 255 || !city || city.length > 100 || !Number.isInteger(ownerId) || ownerId < 1) {
        return res.status(400).send("Enter valid salon details and select an approved owner.");
      }
      const db = this.getPool();
      const categorySlug = await selectCategory(db, req.body.category_slug);
      const [owners] = await db.execute(`SELECT id FROM users
       WHERE id = ?
         AND role = 'barber'
         AND approval_status = 'approved'`, [ownerId]);
      if (!owners.length) {
        return res.status(400).send("The selected owner is not approved.");
      }

      // Geocode the salon address before saving it.
      const coordinates = await geocodeLocation(`${address}, ${city}`);
      await db.execute(`INSERT INTO salons
        (owner_id, name, address, city, description, latitude, longitude, category_slug)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [ownerId, name, address, city, description || null, coordinates?.latitude ?? null, coordinates?.longitude ?? null, categorySlug]);
      res.redirect("/admin/salons?created=1");
    } catch (error) {
      if (error instanceof CategoryError) return res.status(error.status).send(error.message);
      console.error("Admin salon creation error:", error);
      res.status(500).send("Unable to create salon.");
    }
  }


  /** GET /admin/salons/:id/edit. */
  async getAdminSalonsByIdEdit(req, res) {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).send("Invalid salon ID.");
      }
      const db = this.getPool();
      const [rows] = await db.execute(`SELECT id, name, address, city, description, owner_id, category_slug
       FROM salons WHERE id = ?`, [id]);
      if (!rows.length) {
        return res.status(404).send("Salon not found.");
      }
      const [barbers] = await db.execute(`SELECT id, full_name, email
       FROM users
       WHERE role = 'barber' AND approval_status = 'approved'
       ORDER BY full_name`);
      res.render("edit-salon", {
        title: "Admin | Edit Salon",
        salon: rows[0],
        barbers,
        isAdmin: true,
        categories: await categories(db),
        formAction: `/admin/salons/${id}/edit`
      });
    } catch (error) {
      console.error("Admin edit page error:", error);
      res.status(500).send("Unable to load salon.");
    }
  }


  /** POST /admin/salons/:id/edit. */
  async postAdminSalonsByIdEdit(req, res) {
    try {
      const id = Number(req.params.id);
      const name = String(req.body.name || "").trim();
      const address = String(req.body.address || "").trim();
      const city = String(req.body.city || "").trim();
      const description = String(req.body.description || "").trim();
      const ownerId = Number(req.body.owner_id);
      if (!Number.isInteger(id) || id < 1 || !name || name.length > 150 || !address || address.length > 255 || !city || city.length > 100 || !Number.isInteger(ownerId) || ownerId < 1) {
        return res.status(400).send("Complete all required fields.");
      }
      const db = this.getPool();
      const categorySlug = await selectCategory(db, req.body.category_slug);
      const [owners] = await db.execute(`SELECT id FROM users
       WHERE id = ? AND role = 'barber'
         AND approval_status = 'approved'`, [ownerId]);
      if (!owners.length) {
        return res.status(400).send("Select an approved salon owner.");
      }

      // Update coordinates when an admin changes the salon address.
      const coordinates = await geocodeLocation(`${address}, ${city}`);
      const [result] = await db.execute(`UPDATE salons
      SET name = ?, address = ?, city = ?,
          description = ?, owner_id = ?,
          latitude = ?, longitude = ?, category_slug = ?
      WHERE id = ?`, [name, address, city, description || null, ownerId, coordinates?.latitude ?? null, coordinates?.longitude ?? null, categorySlug, id]);
      if (!result.affectedRows) {
        const [existing] = await db.execute("SELECT id FROM salons WHERE id = ?", [id]);
        if (!existing.length) {
          return res.status(404).send("Salon not found.");
        }
      }
      res.redirect("/admin/salons");
    } catch (error) {
      if (error instanceof CategoryError) return res.status(error.status).send(error.message);
      console.error("Admin salon update error:", error);
      res.status(500).send("Unable to update salon.");
    }
  }


  /** POST /admin/applications/:id/approve. */
  async postAdminApplicationsByIdApprove(req, res) {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).send("Invalid application ID.");
      }
      const db = this.getPool();
      await db.execute(`UPDATE users
         SET approval_status = 'approved'
         WHERE id = ? AND role = 'barber'
           AND approval_status = 'pending'`, [id]);
      res.redirect("/admin/applications");
    } catch (error) {
      console.error("Approval error:", error);
      res.status(500).send("Unable to approve application.");
    }
  }


  /** POST /admin/applications/:id/reject. */
  async postAdminApplicationsByIdReject(req, res) {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).send("Invalid application ID.");
      }
      const db = this.getPool();
      await db.execute(`UPDATE users
         SET approval_status = 'rejected'
         WHERE id = ? AND role = 'barber'
           AND approval_status = 'pending'`, [id]);
      res.redirect("/admin/applications");
    } catch (error) {
      console.error("Rejection error:", error);
      res.status(500).send("Unable to reject application.");
    }
  }
}

module.exports = {
  AdminManagementController
};
