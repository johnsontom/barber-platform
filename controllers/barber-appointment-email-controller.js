"use strict";

/** @file HTTP handlers and route registration for barber appointment email. */
const express = require("express");
const {
  positiveInteger
} = require("../services/bookings/appointment-service");
const {
  barberEmail
} = require("../services/salons/barber-service");
const {
  createResetMailer
} = require("../services/email/mail-service");
const {
  QUOTE_COLUMNS
} = require("../services/bookings/booking-quote-service");
const {
  csrf,
  writeLimit,
  errorCode
} = require("../middleware/platform-security");
const EMAIL_NOTICES = {
  sent: {
    success: true,
    message: "Appointment emailed to the booked team member."
  },
  already_sent: {
    success: true,
    message: "This appointment has already been emailed to the team member."
  },
  unconfirmed: {
    message: "Confirm this appointment before sending it to the team member."
  },
  missing_email: {
    message: "Add the booked team member's email in Manage team, then try again."
  },
  unavailable: {
    message: "Email sending is not configured. Configure the salon's email sender, then try again."
  },
  failed: {
    message: "We could not send the appointment email. Please try again."
  }
};
/** BarberAppointmentEmail HTTP controller. Request data stays local to each handler. */
class BarberAppointmentEmailController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireBarber,
    mailer = createResetMailer()
  }) {
    this.getPool = getPool;
    this.requireBarber = requireBarber;
    this.mailer = mailer;
    this.postAppointmentsByIdEmailBarber = this.postAppointmentsByIdEmailBarber.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** POST /appointments/:id/email-barber. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.post("/appointments/:id/email-barber", this.requireBarber, writeLimit(), csrf, this.postAppointmentsByIdEmailBarber);
  }
  async postAppointmentsByIdEmailBarber(req, res) {
    const id = positiveInteger(req.params.id);
    if (!id) return res.status(400).send("Invalid booking reference.");
    if (req.session.user?.role !== "barber") return res.status(403).send("Only salon managers can send appointments to barbers.");
    const notice = code => res.redirect(`/appointments/manage?barber_email=${code}`);
    let connection;
    try {
      connection = await this.getPool().getConnection();
      await connection.beginTransaction();
      // Hold the appointment through SMTP acceptance and the sent marker. Other
      // clicks and status changes must wait and then read the committed state.
      const [owned] = await connection.execute(`SELECT a.* FROM appointments a
        WHERE a.id = ? AND EXISTS (SELECT 1 FROM salons s WHERE s.id = a.salon_id AND s.owner_id = ?) FOR UPDATE`, [id, req.session.user.id]);
      if (!owned.length) {
        await connection.rollback();
        return res.status(404).send("Appointment not found in your salons.");
      }
      if (owned[0].status !== "confirmed") {
        await connection.rollback();
        return notice("unconfirmed");
      }
      const [rows] = await connection.execute(`SELECT a.id, a.appointment_at, a.notes, ${QUOTE_COLUMNS},
        s.name AS salon_name, s.address AS salon_address, s.city AS salon_city,
        categories.staff_singular,
        sv.name AS service_name, sv.price AS service_price, sv.duration_minutes,
        b.full_name AS barber_name, b.email AS barber_email,
        c.full_name AS customer_name, c.email AS customer_email
        FROM appointments a JOIN salons s ON s.id = a.salon_id
        JOIN service_categories categories ON categories.slug = s.category_slug
        JOIN services sv ON sv.id = a.service_id JOIN users c ON c.id = a.customer_id
        LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
        LEFT JOIN salon_barbers b ON b.id = a.barber_id AND b.salon_id = a.salon_id
        WHERE a.id = ? AND s.owner_id = ?`, [id, req.session.user.id]);
      const appointment = rows[0];
      let email;
      try {
        email = barberEmail(appointment?.barber_email);
      } catch {
        email = null;
      }
      if (!email) {
        await connection.rollback();
        return notice("missing_email");
      }
      if (owned[0].barber_email_sent_at && owned[0].barber_email_recipient === email) {
        await connection.rollback();
        return notice("already_sent");
      }
      if (!this.mailer.available) {
        await connection.rollback();
        return notice("unavailable");
      }
      await this.mailer.sendBarberAppointment({
        email,
        appointment
      });
      await connection.execute(`UPDATE appointments SET barber_email_sent_at = UTC_TIMESTAMP(), barber_email_recipient = ? WHERE id = ?`, [email, id]);
      await connection.commit();
      return notice("sent");
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("Barber email rollback failed:", errorCode(rollbackError));
        }
      }
      console.error("Barber appointment email failed:", errorCode(error));
      return notice("failed");
    } finally {
      connection?.release();
    }
  }
}

module.exports = {
  BarberAppointmentEmailController,
  EMAIL_NOTICES
};
