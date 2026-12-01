"use strict";

/** @file HTTP handlers and route registration for dashboard. */
const express = require("express");
const {
  ownedSalonQrCodes
} = require("../services/salons/salon-qr-service");
const {
  salonDirections
} = require("../utils/salon-directions");
const {
  paginateCustomerAppointments
} = require("../utils/customer-appointment-pagination");
const {
  platformSummary
} = require("../services/admin/salon-report-service");
/** Dashboard HTTP controller. Request data stays local to each handler. */
class DashboardController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    requireLogin,
    getPool
  }) {
    this.requireLogin = requireLogin;
    this.getPool = getPool;
    this.getDashboard = this.getDashboard.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** GET /dashboard. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/dashboard", this.requireLogin, this.getDashboard);
  }
  async getDashboard(req, res) {
    try {
      const user = req.session.user;
      const sections = {
        pending: [],
        upcoming: [],
        confirmed: [],
        ongoing: [],
        cancelled: [],
        completed: []
      };
      let appointments = [];
      let appointmentPagination = null;
      const adminSummary = user.role === "admin" ? await platformSummary(this.getPool()) : null;
      const salonQrCodes = user.role === "barber" && user.approvalStatus === "approved" ? await ownedSalonQrCodes(this.getPool(), user.id, req) : [];
      if (user.role === "customer") {
        const db = this.getPool();
        const [rows] = await db.execute(`SELECT
           a.id,
           a.customer_id,
           a.salon_id,
           a.service_id,
           a.barber_id,
           DATE_FORMAT(
             a.appointment_at, '%Y-%m-%dT%H:%i:%s'
           ) AS appointment_at,
           a.status,
           a.notes,
           s.name AS salon_name,
           s.address AS salon_address,
           s.city AS salon_city,
           sv.name AS service_name,
           COALESCE(q.quoted_total, sv.price) AS service_price,
           q.booking_type,
           q.estimated_completion_at,
           COALESCE(q.service_duration_minutes, sv.duration_minutes) AS duration_minutes,
           b.full_name AS barber_name
         FROM appointments a
         JOIN salons s ON s.id = a.salon_id
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         LEFT JOIN salon_barbers b ON b.id = a.barber_id
         WHERE a.customer_id = ?
         ORDER BY a.appointment_at DESC, a.id DESC`, [user.id]);
        appointments = rows.map(row => ({
          ...row,
          directions: salonDirections(row)
        }));
        const now = new Date();
        for (const appointment of appointments) {
          const start = new Date(appointment.appointment_at);
          const duration = Number(appointment.duration_minutes || 0);
          const end = appointment.booking_type === "home" && appointment.estimated_completion_at ? new Date(appointment.estimated_completion_at) : new Date(start.getTime() + duration * 60000);
          if (appointment.status === "pending" || appointment.status === "awaiting_payment") {
            sections.pending.push(appointment);
          } else if (appointment.status === "cancelled") {
            sections.cancelled.push(appointment);
          } else if (appointment.status === "completed") {
            sections.completed.push(appointment);
          } else if (appointment.status === "confirmed") {
            if (now >= start && now < end) {
              sections.ongoing.push(appointment);
            } else if (start > now) {
              sections.upcoming.push(appointment);
            } else {
              // A confirmed booking whose time has passed still needs the salon
              // to mark it completed. Keep it out of the upcoming list.
              sections.confirmed.push(appointment);
            }
          }
        }
      }
      if (user.role === "customer") {
        const paginated = paginateCustomerAppointments(sections, req.query);
        Object.assign(sections, paginated.sections);
        appointmentPagination = paginated.pagination;
      }
      res.render("dashboard", {
        title: "My Dashboard | Barber Finder",
        user,
        appointments,
        sections,
        appointmentPagination,
        adminSummary,
        salonQrCodes,
        bookingCreated: req.query.booking === "created",
        appointmentCancelled: req.query.appointment === "cancelled"
      });
    } catch (error) {
      console.error("Dashboard loading error:", error);
      res.status(500).send("Unable to load your dashboard.");
    }
  }
}

module.exports = {
  DashboardController
};
