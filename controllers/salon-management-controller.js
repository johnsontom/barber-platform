"use strict";

/** @file HTTP handlers and route registration for salon management. */
const express = require("express");
const fs = require("fs");
const {
  salonQrInfo
} = require("../services/salons/salon-qr-service");
const {
  categories
} = require("../services/salons/category-service");
/** SalonManagement HTTP controller. Request data stays local to each handler. */
class SalonManagementController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    salonUpload,
    handleSalonUpload,
    getPool,
    requireBarber,
    requireOwnedSalon
  }) {
    this.salonUpload = salonUpload;
    this.handleSalonUpload = handleSalonUpload;
    this.getPool = getPool;
    this.requireBarber = requireBarber;
    this.requireOwnedSalon = requireOwnedSalon;
    this.postSalonsByIdCoverImage = this.postSalonsByIdCoverImage.bind(this);
    this.postSalonsByIdGallery = this.postSalonsByIdGallery.bind(this);
    this.getSalonsManage = this.getSalonsManage.bind(this);
    this.getSalonsByIdServices = this.getSalonsByIdServices.bind(this);
    this.postSalonsByIdServices = this.postSalonsByIdServices.bind(this);
    this.postSalonsBySalonIdServicesByServiceIdEdit = this.postSalonsBySalonIdServicesByServiceIdEdit.bind(this);
    this.postSalonsBySalonIdServicesByServiceIdDelete = this.postSalonsBySalonIdServicesByServiceIdDelete.bind(this);
    this.getSalonsByIdEdit = this.getSalonsByIdEdit.bind(this);
    this.postSalonsByIdEdit = this.postSalonsByIdEdit.bind(this);
    this.getSalonsAnalytics = this.getSalonsAnalytics.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** POST /salons/:id/cover-image. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.post("/salons/:id/cover-image", this.requireBarber, this.requireOwnedSalon, this.handleSalonUpload(this.salonUpload.single("cover_image")), this.postSalonsByIdCoverImage);
    this.router.post("/salons/:id/gallery", this.requireBarber, this.requireOwnedSalon, this.handleSalonUpload(this.salonUpload.array("gallery_images", 8)), this.postSalonsByIdGallery);
    this.router.get("/salons/manage", this.requireBarber, this.getSalonsManage);

    // Show services for a salon owned by the logged-in owner.
    this.router.get("/salons/:id/services", this.requireBarber, this.getSalonsByIdServices);

    // Add a service.

    // Add a service.

    this.router.post("/salons/:id/services", this.requireBarber, this.handleSalonUpload(this.salonUpload.single("service_image")), this.postSalonsByIdServices);

    // Edit an existing service.

    // Edit an existing service.

    this.router.post("/salons/:salonId/services/:serviceId/edit", this.requireBarber, this.handleSalonUpload(this.salonUpload.single("service_image")), this.postSalonsBySalonIdServicesByServiceIdEdit);

    // Delete a service.
    // Delete a service.
    this.router.post("/salons/:salonId/services/:serviceId/delete", this.requireBarber, this.postSalonsBySalonIdServicesByServiceIdDelete);

    // Owner can only edit salons assigned to their own account.
    // Owner can only edit salons assigned to their own account.
    this.router.get("/salons/:id/edit", this.requireBarber, this.getSalonsByIdEdit);
    this.router.post("/salons/:id/edit", this.requireBarber, this.postSalonsByIdEdit);
    this.router.get("/salons/analytics", this.requireBarber, this.getSalonsAnalytics);
  }
  async postSalonsByIdCoverImage(req, res) {
    try {
      if (!req.file) {
        return res.status(400).send("Please select a cover image.");
      }
      const imageUrl = `/uploads/salons/${req.file.filename}`;
      const db = this.getPool();
      await db.execute(`UPDATE salons
         SET cover_image = ?
         WHERE id = ? AND owner_id = ?`, [imageUrl, req.ownedSalon.id, req.session.user.id]);
      res.redirect("/salons/manage");
    } catch (error) {
      console.error("Salon cover upload error:", error);

      // Remove the new file if saving its database path fails.
      if (req.file) {
        fs.unlink(req.file.path, () => {});
      }
      res.status(500).send("Unable to save salon cover image.");
    }
  }


  /** POST /salons/:id/gallery. */
  async postSalonsByIdGallery(req, res) {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).send("Please select at least one image.");
    }
    const db = this.getPool();
    let connection;
    try {
      connection = await db.getConnection();
      await connection.beginTransaction();
      for (const file of files) {
        const imageUrl = `/uploads/salons/${file.filename}`;
        await connection.execute(`INSERT INTO salon_images (salon_id, image_url)
           VALUES (?, ?)`, [req.ownedSalon.id, imageUrl]);
      }
      await connection.commit();
      res.redirect("/salons/manage");
    } catch (error) {
      if (connection) {
        await connection.rollback();
      }
      console.error("Salon gallery upload error:", error);

      // Remove files if the database operation fails.
      for (const file of files) {
        fs.unlink(file.path, () => {});
      }
      res.status(500).send("Unable to save gallery images.");
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }


  /** GET /salons/manage. */
  async getSalonsManage(req, res) {
    try {
      const db = this.getPool();
      const [salons] = await db.execute(`SELECT
         id,
         name,
         address,
         city,
         description,
         cover_image,
         category_slug,
         status
       FROM salons
       WHERE owner_id = ?
       ORDER BY name ASC`, [req.session.user.id]);
      const salonIds = salons.map(salon => salon.id);
      const allCategories = await categories(db);
      for (const salon of salons) {
        const category = allCategories.find(item => item.slug === salon.category_slug);
        salon.category_name = category?.name;
        salon.category_enabled = Number(category?.enabled) === 1;
        salon.qr = salonQrInfo(salon, req);
      }
      let galleryImages = [];
      if (salonIds.length > 0) {
        const placeholders = salonIds.map(() => "?").join(", ");
        const [images] = await db.execute(`SELECT id, salon_id, image_url, created_at
        FROM salon_images
        WHERE salon_id IN (${placeholders})
        ORDER BY created_at DESC`, salonIds);
        galleryImages = images;
      }
      for (const salon of salons) {
        salon.galleryImages = galleryImages.filter(image => Number(image.salon_id) === Number(salon.id));
      }
      res.render("manage-salons", {
        title: "Manage Salons | Barber Finder",
        salons,
        created: false
      });
      if (salonIds.length) {
        const placeholders = salonIds.map(() => "?").join(", ");
        const [images] = await db.execute(`SELECT id, salon_id, image_url, created_at
        FROM salon_images
        WHERE salon_id IN (${placeholders})
        ORDER BY created_at DESC`, salonIds);
        galleryImages = images;
      }
      for (const salon of salons) {
        salon.galleryImages = galleryImages.filter(image => image.salon_id === salon.id);
      }
    } catch (error) {
      console.error("Owner salon page error:", error);
      res.status(500).send("Unable to load salon management.");
    }
  }


  /** GET /salons/:id/services. */
  async getSalonsByIdServices(req, res) {
    try {
      const salonId = Number(req.params.id);
      if (!Number.isInteger(salonId) || salonId < 1) {
        return res.status(400).send("Invalid salon ID.");
      }
      const db = this.getPool();

      // Confirm this salon belongs to the logged-in owner.
      const [salons] = await db.execute(`SELECT id, name, address, city, description, cover_image, status
       FROM salons
       WHERE id = ? AND owner_id = ?
       LIMIT 1`, [salonId, req.session.user.id]);
      if (!salons.length) {
        return res.status(404).send("Salon not found.");
      }

      // Do not allow service management for banned or inactive salons.
      if (salons[0].status && salons[0].status !== "active") {
        return res.status(403).send("This salon is currently inactive. Contact the platform administrator.");
      }
      const [services] = await db.execute(`SELECT id, salon_id, name, description, price, duration_minutes, image_url
       FROM services
       WHERE salon_id = ?
       ORDER BY name ASC`, [salonId]);
      res.render("manage-services", {
        title: "Services & Pricing",
        salon: salons[0],
        services,
        error: null
      });
    } catch (error) {
      console.error("Load services error:", error);
      res.status(500).send("Unable to load services.");
    }
  }


  /** POST /salons/:id/services. */
  async postSalonsByIdServices(req, res) {
    try {
      const salonId = Number(req.params.id);
      const name = String(req.body.name || "").trim();
      const description = String(req.body.description || "").trim();
      const priceText = String(req.body.price ?? "").trim();
      const durationText = String(req.body.duration_minutes ?? "").trim();
      const price = Number(priceText);
      const duration = Number(durationText);
      if (!Number.isInteger(salonId) || salonId < 1 || !name || name.length > 120 || description.length > 2000 || priceText === "" || !Number.isFinite(price) || !/^\d+(\.\d{1,2})?$/.test(priceText) || price < 0 || price > 999999.99 || durationText === "" || !Number.isInteger(duration) || duration < 1 || duration > 65535) {
        return res.status(400).send("Check the service name, description, price and duration.");
      }
      const db = this.getPool();

      // Verify the salon belongs to this owner and is active.
      const [salons] = await db.execute(`SELECT id
         FROM salons
         WHERE id = ? AND owner_id = ? AND status = 'active'`, [salonId, req.session.user.id]);
      if (!salons.length) {
        return res.status(404).send("Active salon not found or it does not belong to your account.");
      }
      const imageUrl = req.file ? `/uploads/salons/${req.file.filename}` : null;
      await db.execute(`INSERT INTO services
          (salon_id, name, description, price, duration_minutes, image_url)
         VALUES (?, ?, ?, ?, ?, ?)`, [salonId, name, description || null, price.toFixed(2), duration, imageUrl]);
      res.redirect(`/salons/${salonId}/services`);
    } catch (error) {
      console.error("Add service error:", error);
      res.status(500).send("Unable to add service.");
    }
  }


  /** POST /salons/:salonId/services/:serviceId/edit. */
  async postSalonsBySalonIdServicesByServiceIdEdit(req, res) {
    try {
      const salonId = Number(req.params.salonId);
      const serviceId = Number(req.params.serviceId);
      const name = String(req.body.name || "").trim();
      const description = String(req.body.description || "").trim();
      const priceText = String(req.body.price ?? "").trim();
      const durationText = String(req.body.duration_minutes ?? "").trim();
      const price = Number(priceText);
      const duration = Number(durationText);
      if (!Number.isInteger(salonId) || salonId < 1 || !Number.isInteger(serviceId) || serviceId < 1 || !name || name.length > 120 || description.length > 2000 || priceText === "" || !Number.isFinite(price) || !/^\d+(\.\d{1,2})?$/.test(priceText) || price < 0 || price > 999999.99 || durationText === "" || !Number.isInteger(duration) || duration < 1 || duration > 65535) {
        return res.status(400).send("Check the service details.");
      }
      const db = this.getPool();
      const imageUrl = req.file ? `/uploads/salons/${req.file.filename}` : null;
      const [result] = await db.execute(`UPDATE services AS sv
         INNER JOIN salons AS s ON s.id = sv.salon_id
         SET sv.name = ?,
             sv.description = ?,
             sv.price = ?,
             sv.duration_minutes = ?,
             sv.image_url = COALESCE(?, sv.image_url)
         WHERE sv.id = ?
           AND sv.salon_id = ?
           AND s.owner_id = ?`, [name, description || null, price.toFixed(2), duration, imageUrl, serviceId, salonId, req.session.user.id]);
      if (!result.affectedRows) {
        const [existing] = await db.execute(`SELECT sv.id
           FROM services sv
           INNER JOIN salons s ON s.id = sv.salon_id
           WHERE sv.id = ?
             AND sv.salon_id = ?
             AND s.owner_id = ?`, [serviceId, salonId, req.session.user.id]);
        if (!existing.length) {
          return res.status(404).send("Service not found.");
        }
      }
      res.redirect(`/salons/${salonId}/services`);
    } catch (error) {
      console.error("Edit service error:", error);
      res.status(500).send("Unable to update service.");
    }
  }


  /** POST /salons/:salonId/services/:serviceId/delete. */
  async postSalonsBySalonIdServicesByServiceIdDelete(req, res) {
    try {
      const salonId = Number(req.params.salonId);
      const serviceId = Number(req.params.serviceId);
      if (!Number.isInteger(salonId) || salonId < 1 || !Number.isInteger(serviceId) || serviceId < 1) {
        return res.status(400).send("Invalid service or salon ID.");
      }
      const db = this.getPool();
      const [result] = await db.execute(`DELETE sv FROM services sv
         INNER JOIN salons s ON s.id = sv.salon_id
         WHERE sv.id = ?
           AND sv.salon_id = ?
           AND s.owner_id = ?`, [serviceId, salonId, req.session.user.id]);
      if (!result.affectedRows) {
        return res.status(404).send("Service not found.");
      }
      res.redirect(`/salons/${salonId}/services`);
    } catch (error) {
      if (error.code === "ER_ROW_IS_REFERENCED_2") {
        return res.status(409).send("This service is linked to appointments and cannot be deleted.");
      }
      console.error("Delete service error:", error);
      res.status(500).send("Unable to delete service.");
    }
  }


  /** GET /salons/:id/edit. */
  async getSalonsByIdEdit(req, res) {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).send("Invalid salon ID.");
      }
      const db = this.getPool();
      const [rows] = await db.execute(`SELECT id, name, address, city, description, owner_id
       FROM salons
       WHERE id = ? AND owner_id = ?`, [id, req.session.user.id]);
      if (!rows.length) {
        return res.status(404).send("Salon not found.");
      }
      res.render("edit-salon", {
        title: "Edit My Salon",
        salon: rows[0],
        barbers: [],
        isAdmin: false,
        formAction: `/salons/${id}/edit`
      });
    } catch (error) {
      console.error("Owner edit page error:", error);
      res.status(500).send("Unable to load salon.");
    }
  }


  /** POST /salons/:id/edit. */
  async postSalonsByIdEdit(req, res) {
    try {
      const id = Number(req.params.id);
      const name = String(req.body.name || "").trim();
      const address = String(req.body.address || "").trim();
      const city = String(req.body.city || "").trim();
      const description = String(req.body.description || "").trim();
      if (!Number.isInteger(id) || id < 1 || !name || name.length > 150 || !address || address.length > 255 || !city || city.length > 100 || description.length > 1000) {
        return res.status(400).send("Check your details. The description must not exceed 1,000 characters.");
      }
      const db = this.getPool();

      // Update coordinates when the salon owner changes the address.
      const coordinates = await geocodeLocation(`${address}, ${city}`);
      const [result] = await db.execute(`UPDATE salons
      SET name = ?, address = ?, city = ?, description = ?,
          latitude = ?, longitude = ?
      WHERE id = ? AND owner_id = ?`, [name, address, city, description || null, coordinates?.latitude ?? null, coordinates?.longitude ?? null, id, req.session.user.id]);
      if (!result.affectedRows) {
        const [existing] = await db.execute(`SELECT id FROM salons
         WHERE id = ? AND owner_id = ?`, [id, req.session.user.id]);
        if (!existing.length) {
          return res.status(404).send("Salon not found.");
        }
      }
      res.redirect("/salons/manage");
    } catch (error) {
      console.error("Owner salon update error:", error);
      res.status(500).send("Unable to update salon.");
    }
  }


  /** GET /salons/analytics. */
  async getSalonsAnalytics(req, res) {
    try {
      const db = this.getPool();
      const ownerId = req.session.user.id;

      // Get only salons assigned to this owner.
      const [salons] = await db.execute(`SELECT id, name
       FROM salons
       WHERE owner_id = ?
       ORDER BY name ASC`, [ownerId]);

      // Validate selected salon.
      let selectedSalonId = null;
      if (req.query.salon_id !== undefined && req.query.salon_id !== "all") {
        selectedSalonId = Number(req.query.salon_id);
        if (!Number.isInteger(selectedSalonId) || selectedSalonId < 1 || !salons.some(salon => Number(salon.id) === selectedSalonId)) {
          return res.status(403).send("That salon is not assigned to your account.");
        }
      }

      // Date helpers use local calendar dates.
      const formatDate = date => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        return `${year}-${month}-${day}`;
      };
      const parseDate = value => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) {
          return null;
        }
        const date = new Date(`${value}T00:00:00`);
        if (Number.isNaN(date.getTime()) || formatDate(date) !== value) {
          return null;
        }
        return date;
      };
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // Available periods: week, month, year, custom.
      const allowedPeriods = ["week", "month", "year", "custom"];
      let period = String(req.query.period || "month");
      if (!allowedPeriods.includes(period)) {
        period = "month";
      }
      let start;
      let end;
      if (period === "week") {
        start = new Date(today);
        const weekday = (start.getDay() + 6) % 7;
        start.setDate(start.getDate() - weekday);
        end = new Date(start);
        end.setDate(end.getDate() + 7);
      } else if (period === "year") {
        start = new Date(today.getFullYear(), 0, 1);
        end = new Date(today.getFullYear() + 1, 0, 1);
      } else if (period === "custom") {
        const customStart = parseDate(String(req.query.start_date || ""));
        const customEnd = parseDate(String(req.query.end_date || ""));
        if (!customStart || !customEnd) {
          return res.status(400).send("For a custom report, select valid start and end dates.");
        }
        if (customStart > customEnd) {
          return res.status(400).send("The start date must be before or equal to the end date.");
        }

        // Prevent unexpectedly large reports.
        const days = (customEnd.getTime() - customStart.getTime()) / 86400000;
        if (days > 366) {
          return res.status(400).send("Custom reports cannot exceed 367 calendar days.");
        }
        start = customStart;
        end = new Date(customEnd);
        end.setDate(end.getDate() + 1);
      } else {
        start = new Date(today.getFullYear(), today.getMonth(), 1);
        end = new Date(today.getFullYear(), today.getMonth() + 1, 1);
      }
      const startDate = formatDate(start);

      // end is exclusive in SQL.
      const endDate = formatDate(end);
      const salonIds = selectedSalonId ? [selectedSalonId] : salons.map(salon => Number(salon.id));
      const emptySummary = {
        totalBookings: 0,
        completedBookings: 0,
        pendingBookings: 0,
        cancelledBookings: 0,
        completedRevenue: 0,
        averageRating: null,
        reviewCount: 0,
        averageBookingValue: 0
      };
      let summary = {
        ...emptySummary
      };
      let monthlyRevenue = [];
      let maxMonthlyRevenue = 1;
      let popularServices = [];
      let recentAppointments = [];
      if (salonIds.length) {
        const placeholders = salonIds.map(() => "?").join(", ");
        const dateCondition = "a.appointment_at >= ? AND a.appointment_at < ?";
        const dateParams = [startDate, endDate];

        // Summary for the selected period.
        const [summaryRows] = await db.execute(`SELECT
           COUNT(*) AS totalBookings,
           COALESCE(SUM(a.status = 'completed'), 0)
             AS completedBookings,
           COALESCE(SUM(a.status = 'pending'), 0)
             AS pendingBookings,
           COALESCE(SUM(a.status = 'cancelled'), 0)
             AS cancelledBookings,
           COALESCE(
             SUM(
               CASE
                 WHEN a.status = 'completed' THEN COALESCE(q.quoted_total, sv.price)
                 ELSE 0
               END
             ),
             0
           ) AS completedRevenue
         FROM appointments a
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         WHERE a.salon_id IN (${placeholders})
           AND ${dateCondition}`, [...salonIds, ...dateParams]);
        summary = {
          ...emptySummary,
          ...(summaryRows[0] || {})
        };
        summary.totalBookings = Number(summary.totalBookings) || 0;
        summary.completedBookings = Number(summary.completedBookings) || 0;
        summary.pendingBookings = Number(summary.pendingBookings) || 0;
        summary.cancelledBookings = Number(summary.cancelledBookings) || 0;
        summary.completedRevenue = Number(summary.completedRevenue) || 0;
        summary.averageBookingValue = summary.completedBookings > 0 ? summary.completedRevenue / summary.completedBookings : 0;

        // Reviews submitted during the selected period.
        const [reviewRows] = await db.execute(`SELECT
           AVG(r.rating) AS averageRating,
           COUNT(*) AS reviewCount
         FROM reviews r
         WHERE r.salon_id IN (${placeholders})
           AND r.created_at >= ?
           AND r.created_at < ?`, [...salonIds, ...dateParams]);
        summary.averageRating = reviewRows[0].averageRating === null ? null : Number(reviewRows[0].averageRating);
        summary.reviewCount = Number(reviewRows[0].reviewCount) || 0;

        // Show daily bars for weekly/custom reports;
        // monthly bars for monthly/yearly reports.
        const dailyTrend = period === "week" || period === "custom";
        const trendKey = dailyTrend ? "DATE(a.appointment_at)" : "DATE_FORMAT(a.appointment_at, '%Y-%m')";
        const trendLabel = dailyTrend ? "DATE_FORMAT(a.appointment_at, '%d %b %Y')" : "DATE_FORMAT(a.appointment_at, '%b %Y')";
        const [trendRows] = await db.execute(`SELECT
           ${trendKey} AS periodKey,
           ${trendLabel} AS monthLabel,
           COUNT(*) AS bookings,
           COALESCE(
             SUM(
               CASE
                 WHEN a.status = 'completed' THEN COALESCE(q.quoted_total, sv.price)
                 ELSE 0
               END
             ),
             0
           ) AS revenue
         FROM appointments a
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         WHERE a.salon_id IN (${placeholders})
           AND ${dateCondition}
         GROUP BY periodKey, monthLabel
         ORDER BY periodKey ASC`, [...salonIds, ...dateParams]);
        monthlyRevenue = trendRows.map(row => ({
          monthLabel: row.monthLabel,
          bookings: Number(row.bookings) || 0,
          revenue: Number(row.revenue) || 0
        }));
        maxMonthlyRevenue = Math.max(1, ...monthlyRevenue.map(item => item.revenue));

        // Most-booked services for the same period.
        const [serviceRows] = await db.execute(`SELECT
           sv.name,
           COUNT(a.id) AS bookings,
           COALESCE(
             SUM(
               CASE
                 WHEN a.status = 'completed' THEN COALESCE(q.quoted_total, sv.price)
                 ELSE 0
               END
             ),
             0
           ) AS revenue
         FROM appointments a
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         WHERE a.salon_id IN (${placeholders})
           AND ${dateCondition}
         GROUP BY sv.id, sv.name
         ORDER BY bookings DESC, revenue DESC
         LIMIT 6`, [...salonIds, ...dateParams]);
        popularServices = serviceRows.map(row => ({
          name: row.name,
          bookings: Number(row.bookings) || 0,
          revenue: Number(row.revenue) || 0
        }));

        // Recent appointments in the selected period.
        const [appointmentRows] = await db.execute(`SELECT
           a.id,
           a.appointment_at,
           a.status,
           c.full_name AS customer_name,
           s.name AS salon_name,
           sv.name AS service_name,
           COALESCE(q.quoted_total, sv.price) AS service_price
         FROM appointments a
         JOIN users c ON c.id = a.customer_id
         JOIN salons s ON s.id = a.salon_id
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         WHERE a.salon_id IN (${placeholders})
           AND ${dateCondition}
         ORDER BY a.appointment_at DESC
         LIMIT 8`, [...salonIds, ...dateParams]);
        recentAppointments = appointmentRows;
      }
      res.render("salon-analytics", {
        title: "Salon Analytics | Barber Finder",
        user: req.session.user,
        salons,
        selectedSalonId,
        period,
        startDate,
        endDate,
        summary,
        monthlyRevenue,
        maxMonthlyRevenue,
        popularServices,
        recentAppointments
      });
    } catch (error) {
      console.error("Salon analytics error:", error);
      res.status(500).send("Unable to load salon analytics.");
    }
  }
}

module.exports = {
  SalonManagementController
};
