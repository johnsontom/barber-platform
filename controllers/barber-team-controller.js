"use strict";

/** @file HTTP handlers and route registration for barber team. */
const express = require("express");
const {
  positiveInteger
} = require("../services/bookings/appointment-service");
const {
  BookingError
} = require("../services/bookings/home-visit-service");
const {
  barberEmail,
  serviceIds,
  loadBarberServices
} = require("../services/salons/barber-service");
const {
  formToken,
  csrf,
  writeLimit,
  errorCode
} = require("../middleware/platform-security");
/** BarberTeam HTTP controller. Request data stays local to each handler. */
class BarberTeamController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireBarber,
    upload = (req, res, next) => next()
  }) {
    this.getPool = getPool;
    this.requireBarber = requireBarber;
    this.upload = upload;
    this.save = this.save.bind(this);
    this.getSalonsByIdBarbers = this.getSalonsByIdBarbers.bind(this);
    this.postSalonsBySalonIdBarbersByBarberIdDelete = this.postSalonsBySalonIdBarbersByBarberIdDelete.bind(this);
    this.router = express.Router();
    this.limit = writeLimit();
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/salons/:id/barbers", this.requireBarber, this.getSalonsByIdBarbers);
    this.router.post("/salons/:id/barbers", this.requireBarber, this.limit, this.upload, csrf, this.save);
    this.router.post("/salons/:salonId/barbers/:barberId/edit", this.requireBarber, this.limit, this.upload, csrf, this.save);
    this.router.post("/salons/:salonId/barbers/:barberId/delete", this.requireBarber, this.limit, csrf, this.postSalonsBySalonIdBarbersByBarberIdDelete);
  }

  /** Validate and save this feature's submitted changes inside the required transaction. */
  async save(req, res) {
    const salonId = positiveInteger(req.params.salonId || req.params.id);
    const editing = req.params.barberId !== undefined;
    const barberId = editing ? positiveInteger(req.params.barberId) : null;
    let connection;
    try {
      const fullName = typeof req.body.full_name === "string" ? req.body.full_name.trim() : "";
      const speciality = typeof req.body.speciality === "string" ? req.body.speciality.trim() : "";
      const bio = typeof req.body.bio === "string" ? req.body.bio.trim() : "";
      const email = barberEmail(req.body.email);
      const selected = serviceIds(req.body.service_ids);
      if (!salonId || editing && !barberId || !fullName || fullName.length > 120 || !speciality || speciality.length > 120 || bio.length > 3000) throw new BookingError("Check the barber's name, speciality and bio.");
      connection = await this.getPool().getConnection();
      await connection.beginTransaction();
      const [salons] = await connection.execute(`SELECT id FROM salons
        WHERE id = ? AND owner_id = ? ${editing ? "" : "AND status = 'active'"} FOR SHARE`, [salonId, req.session.user.id]);
      if (!salons.length) throw new BookingError("Salon not found or not assigned to your account.", 404);
      // Booking locks the service before the barber too. Keep this order so a
      // service assignment cannot disappear between booking validation and commit.
      const [services] = await connection.execute("SELECT id FROM services WHERE salon_id = ? ORDER BY id FOR SHARE", [salonId]);
      if (selected.some(id => !services.some(service => Number(service.id) === id))) {
        throw new BookingError("Choose services that belong to this salon.");
      }
      let existing = null;
      if (editing) {
        const [barbers] = await connection.execute("SELECT id, profile_image FROM salon_barbers WHERE id = ? AND salon_id = ? FOR UPDATE", [barberId, salonId]);
        if (!barbers.length) throw new BookingError("Barber not found.", 404);
        existing = barbers[0];
      }
      const image = req.file ? `/uploads/salons/${req.file.filename}` : existing?.profile_image || null;
      let savedId = barberId;
      if (editing) {
        await connection.execute(`UPDATE salon_barbers SET full_name = ?, email = ?, speciality = ?, bio = ?, profile_image = ?
          WHERE id = ? AND salon_id = ?`, [fullName, email, speciality, bio || null, image, barberId, salonId]);
        await connection.execute("DELETE FROM salon_barber_services WHERE barber_id = ? AND salon_id = ?", [barberId, salonId]);
      } else {
        const [result] = await connection.execute(`INSERT INTO salon_barbers (salon_id, full_name, email, speciality, bio, profile_image)
          VALUES (?, ?, ?, ?, ?, ?)`, [salonId, fullName, email, speciality, bio || null, image]);
        savedId = result.insertId;
      }
      for (const id of selected) {
        await connection.execute("INSERT INTO salon_barber_services (salon_id, barber_id, service_id) VALUES (?, ?, ?)", [salonId, savedId, id]);
      }
      await connection.commit();
      return res.redirect(`/salons/${salonId}/barbers`);
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("Barber profile rollback failed:", errorCode(rollbackError));
        }
      }
      if (error instanceof BookingError) return res.status(error.status).send(error.message);
      console.error("Save barber error:", errorCode(error));
      return res.status(500).send("Unable to save the barber. Please try again.");
    } finally {
      connection?.release();
    }
  }


  /** GET /salons/:id/barbers. */
  async getSalonsByIdBarbers(req, res) {
    const salonId = positiveInteger(req.params.id);
    if (!salonId) return res.status(400).send("Invalid salon ID.");
    try {
      const db = this.getPool();
      const [salons] = await db.execute(`SELECT s.id, s.name, s.status, c.staff_singular, c.staff_plural
        FROM salons s JOIN service_categories c ON c.slug = s.category_slug
        WHERE s.id = ? AND s.owner_id = ? LIMIT 1`, [salonId, req.session.user.id]);
      if (!salons.length) return res.status(404).send("Salon not found.");
      const [barbers] = await db.execute(`SELECT id, full_name, email, speciality, bio, profile_image, created_at
        FROM salon_barbers WHERE salon_id = ? ORDER BY full_name ASC`, [salonId]);
      const [services] = await db.execute("SELECT id, name FROM services WHERE salon_id = ? ORDER BY name ASC", [salonId]);
      const assignments = await loadBarberServices(db, salonId);
      res.set("Cache-Control", "no-store");
      return res.render("manage-barbers", {
        title: "Manage Barbers",
        salon: salons[0],
        services,
        staff_singular: salons[0].staff_singular || "Barber",
        staff_plural: salons[0].staff_plural || "Barbers",
        barbers: barbers.map(barber => ({
          ...barber,
          serviceIds: assignments.filter(row => Number(row.barber_id) === Number(barber.id)).map(row => Number(row.service_id))
        })),
        platformToken: formToken(req),
        error: null
      });
    } catch (error) {
      console.error("Load barbers error:", errorCode(error));
      return res.status(500).send("Unable to load barbers.");
    }
  }


  /** POST /salons/:salonId/barbers/:barberId/delete. */
  async postSalonsBySalonIdBarbersByBarberIdDelete(req, res) {
    const salonId = positiveInteger(req.params.salonId),
      barberId = positiveInteger(req.params.barberId);
    if (!salonId || !barberId) return res.status(400).send("Invalid salon or barber ID.");
    try {
      const [result] = await this.getPool().execute(`DELETE sb FROM salon_barbers sb JOIN salons s ON s.id = sb.salon_id
        WHERE sb.id = ? AND sb.salon_id = ? AND s.owner_id = ?`, [barberId, salonId, req.session.user.id]);
      if (!result.affectedRows) return res.status(404).send("Barber not found.");
      return res.redirect(`/salons/${salonId}/barbers`);
    } catch (error) {
      console.error("Delete barber error:", errorCode(error));
      return res.status(500).send("Unable to delete barber.");
    }
  }
}

module.exports = {
  BarberTeamController
};
