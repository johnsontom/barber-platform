"use strict";

/** @file HTTP handlers and route registration for barber availability. */
const crypto = require("crypto");
const express = require("express");
const {
  OPENING_HOURS,
  OPENING_HOURS_LABEL,
  positiveInteger,
  formatDateOnly,
  parseDateOnly,
  asDate,
  toMysqlDateTime
} = require("../services/bookings/appointment-service");
const {
  WEEK_DAYS,
  AvailabilityError,
  availabilityTables,
  validateShift,
  loadAvailability,
  weeklyForDisplay,
  availabilityCoversBlock
} = require("../services/availability/availability-service");
function availabilityUrl(salonId, barberId, bookingType = "salon") {
  return `/salons/availability?salon_id=${salonId}&barber_id=${barberId}&booking_type=${bookingType}`;
}
async function assertBookingsFit(connection, salonId, barberId, availability, bookingType) {
  // Home rota changes protect arrival through the saved completion, including
  // setup when booked. Travel remains reserved outside the home working hours.
  const blockStart = bookingType === "home" ? "a.appointment_at" : "COALESCE(q.reserved_start, a.appointment_at)";
  const treatmentEnd = "DATE_ADD(a.appointment_at, INTERVAL COALESCE(q.service_duration_minutes, sv.duration_minutes) MINUTE)";
  const blockEnd = bookingType === "home" ? `COALESCE(q.estimated_completion_at, ${treatmentEnd})` : `COALESCE(q.reserved_end, ${treatmentEnd})`;
  const [bookings] = await connection.execute(`SELECT a.id, a.appointment_at,
       ${blockStart} AS block_start,
       ${blockEnd} AS block_end
     FROM appointments a
     JOIN services sv ON sv.id = a.service_id
     LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
     WHERE a.salon_id = ? AND (a.barber_id = ? OR a.barber_id IS NULL)
       AND COALESCE(q.booking_type, 'salon') = ?
       AND a.status IN ('pending', 'confirmed','awaiting_payment')
       AND (a.status!='awaiting_payment' OR EXISTS (SELECT 1 FROM booking_payments bp WHERE bp.appointment_id=a.id AND bp.hold_expires_at>UTC_TIMESTAMP()))
       AND ${blockEnd} > ?
     ORDER BY a.appointment_at`, [salonId, barberId, bookingType, toMysqlDateTime(new Date())]);
  for (const booking of bookings) {
    const start = asDate(booking.block_start),
      end = asDate(booking.block_end);
    const dateValue = formatDateOnly(start);
    if (!availabilityCoversBlock(availability, start, end, OPENING_HOURS, bookingType)) {
      throw new AvailabilityError(`This change conflicts with booking BP-${String(booking.id).padStart(4, "0")} on ${dateValue}. Reschedule or cancel that booking before changing availability.`, 409);
    }
  }
}


/** Availability HTTP controller. Request data stays local to each handler. */
class AvailabilityController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireBarber
  }) {
    this.getPool = getPool;
    this.requireBarber = requireBarber;
    this.render = this.render.bind(this);
    this.failure = this.failure.bind(this);
    this.save = this.save.bind(this);
    this.useSalonsAvailability = this.useSalonsAvailability.bind(this);
    this.useSalonsBySalonIdBarbersByBarberIdAvailability = this.useSalonsBySalonIdBarbersByBarberIdAvailability.bind(this);
    this.getSalonsAvailability = this.getSalonsAvailability.bind(this);
    this.postWeeklyAvailability = this.postWeeklyAvailability.bind(this);
    this.postDateAvailability = this.postDateAvailability.bind(this);
    this.deleteDateAvailability = this.deleteDateAvailability.bind(this);
    this.router = express.Router();
    this.base = "/salons/:salonId/barbers/:barberId/availability";
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use("/salons/availability", this.requireBarber, this.useSalonsAvailability);
    this.router.use("/salons/:salonId/barbers/:barberId/availability", this.requireBarber, this.useSalonsBySalonIdBarbersByBarberIdAvailability);
    this.router.get("/salons/availability", this.getSalonsAvailability);
    this.router.post(this.base + "/weekly", this.postWeeklyAvailability);
    this.router.post(this.base + "/dates", this.postDateAvailability);
    this.router.post(this.base + "/dates/delete", this.deleteDateAvailability);
  }


  /** Load this feature's form data and render its current selections and feedback. */
  async render(req, res, {
    salonId,
    barberId,
    bookingType = "salon",
    status = 200,
    error = null,
    submitted = null
  } = {}) {
    const db = this.getPool();
    const [salons] = await db.execute(`SELECT s.id, s.name, c.staff_singular, c.staff_plural FROM salons s
       JOIN service_categories c ON c.slug = s.category_slug WHERE s.owner_id = ? ORDER BY s.name`, [req.session.user.id]);
    const salon = salonId ? salons.find(item => Number(item.id) === salonId) : salons[0];
    if (salonId && !salon) throw new AvailabilityError("Salon not found.", 404);
    let barbers = [],
      barber = null,
      availability = {
        weekly: [],
        overrides: []
      };
    if (salon) {
      [barbers] = await db.execute(`SELECT id, full_name, speciality FROM salon_barbers WHERE salon_id = ? ORDER BY full_name`, [salon.id]);
      barber = barberId ? barbers.find(item => Number(item.id) === barberId) : barbers[0];
      if (barberId && !barber) throw new AvailabilityError("Barber not found in this salon.", 404);
      if (barber) availability = await loadAvailability(db, barber.id, bookingType);
    }
    req.session.availabilityToken ||= crypto.randomBytes(32).toString("hex");
    const todayValue = formatDateOnly(new Date());
    const week = weeklyForDisplay(availability, OPENING_HOURS, bookingType).map(row => {
      const input = submitted?.days?.[row.day];
      return input ? {
        ...row,
        is_working: input.is_working === "0" ? 0 : 1,
        start_time: typeof input.start_time === "string" ? input.start_time : "",
        end_time: typeof input.end_time === "string" ? input.end_time : ""
      } : row;
    });
    return res.status(status).render("manage-availability", {
      title: "Barber Availability",
      salons,
      salon,
      barbers,
      barber,
      week,
      bookingType,
      staff_singular: salon?.staff_singular || "Team member",
      staff_plural: salon?.staff_plural || "Team members",
      overrides: availability.overrides.filter(row => row.date_value >= todayValue),
      hasSavedRota: availability.weekly.length > 0,
      todayValue,
      openingHoursLabel: OPENING_HOURS_LABEL,
      availabilityToken: req.session.availabilityToken,
      error,
      saved: !error && req.query.saved === "1",
      dateForm: submitted?.date ? submitted : {}
    });
  }


  /** Present validation errors clearly and handle unavailable data without exposing internals. */
  failure(res, error) {
    if (error instanceof AvailabilityError) return res.status(error.status).send(error.message);
    console.error("Barber availability error:", {
      code: error.code,
      message: error.message
    });
    return res.status(500).send(error.code === "ER_NO_SUCH_TABLE" ? "Availability needs a database update. Run npm run db:migrate, then reload this page." : "Unable to load or save barber availability. Please try again.");
  }

  /** Validate and save this feature's submitted changes inside the required transaction. */
  async save(req, res, kind) {
    const salonId = positiveInteger(req.params.salonId),
      barberId = positiveInteger(req.params.barberId);
    if (!salonId || !barberId) return res.status(400).send("Invalid salon or barber ID.");
    if (typeof req.body.availability_token !== "string" || req.body.availability_token !== req.session.availabilityToken) {
      return res.status(403).send("Your availability form has expired. Reload the page and try again.");
    }
    let connection;
    const bookingType = req.body.booking_type || "salon";
    try {
      const tables = availabilityTables(bookingType);
      connection = await this.getPool().getConnection();
      await connection.beginTransaction();
      const [barbers] = await connection.execute(`SELECT id FROM salon_barbers WHERE id = ? AND salon_id = ? FOR UPDATE`, [barberId, salonId]);
      if (!barbers.length) throw new AvailabilityError("Barber not found in your salon.", 404);
      // A shared salon lock protects ownership without blocking the shared
      // foreign-key locks used when other barbers receive new appointments.
      const [owned] = await connection.execute(`SELECT id FROM salons WHERE id = ? AND owner_id = ? FOR SHARE`, [salonId, req.session.user.id]);
      if (!owned.length) throw new AvailabilityError("Barber not found in your salon.", 404);
      const availability = await loadAvailability(connection, barberId, bookingType);
      let weekly, dateValue, shift;
      if (kind === "weekly") {
        weekly = WEEK_DAYS.map(({
          day,
          name
        }) => ({
          weekday: day,
          ...validateShift(req.body.days?.[day], name, OPENING_HOURS[day], bookingType)
        }));
        availability.weekly = weekly;
      } else {
        dateValue = req.body.date;
        const date = parseDateOnly(dateValue);
        if (!date || kind === "date" && dateValue < formatDateOnly(new Date())) {
          throw new AvailabilityError("Choose today or a future date for the availability change.");
        }
        if (kind === "date") shift = validateShift(req.body, dateValue, OPENING_HOURS[date.getDay()], bookingType);
        availability.overrides = availability.overrides.filter(row => row.date_value !== dateValue);
        if (shift) availability.overrides.push({
          date_value: dateValue,
          ...shift
        });
      }
      await assertBookingsFit(connection, salonId, barberId, availability, bookingType);
      if (weekly) {
        for (const row of weekly) await connection.execute(`INSERT INTO ${tables.weekly} (barber_id, weekday, is_working, start_time, end_time)
           VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE is_working = VALUES(is_working),
             start_time = VALUES(start_time), end_time = VALUES(end_time)`, [barberId, row.weekday, row.is_working, row.start_time, row.end_time]);
      } else if (shift) {
        await connection.execute(`INSERT INTO ${tables.dates} (barber_id, availability_date, is_working, start_time, end_time)
           VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE is_working = VALUES(is_working),
             start_time = VALUES(start_time), end_time = VALUES(end_time)`, [barberId, dateValue, shift.is_working, shift.start_time, shift.end_time]);
      } else {
        await connection.execute(`DELETE FROM ${tables.dates} WHERE barber_id = ? AND availability_date = ?`, [barberId, dateValue]);
      }
      await connection.commit();
      return res.redirect(availabilityUrl(salonId, barberId, bookingType) + "&saved=1");
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("Availability rollback failed:", {
            code: rollbackError.code
          });
        }
        connection.release();
        connection = null;
      }
      if (error instanceof AvailabilityError && error.status !== 404) {
        try {
          return await this.render(req, res, {
            salonId,
            barberId,
            bookingType: ["salon", "home"].includes(bookingType) ? bookingType : "salon",
            status: error.status,
            error: error.message,
            submitted: kind === "delete" ? null : req.body
          });
        } catch (renderError) {
          return this.failure(res, renderError);
        }
      }
      return this.failure(res, error);
    } finally {
      if (connection) connection.release();
    }
  }


  /** USE /salons/availability. */
  useSalonsAvailability(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }


  /** USE /salons/:salonId/barbers/:barberId/availability. */
  useSalonsBySalonIdBarbersByBarberIdAvailability(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }


  /** GET /salons/availability. */
  async getSalonsAvailability(req, res) {
    try {
      const salonId = req.query.salon_id === undefined ? null : positiveInteger(req.query.salon_id);
      const barberId = req.query.barber_id === undefined ? null : positiveInteger(req.query.barber_id);
      const bookingType = req.query.booking_type || "salon";
      availabilityTables(bookingType);
      if (req.query.salon_id !== undefined && !salonId || req.query.barber_id !== undefined && !barberId) {
        throw new AvailabilityError("Choose a valid salon and barber.");
      }
      return await this.render(req, res, {
        salonId,
        barberId,
        bookingType
      });
    } catch (error) {
      return this.failure(res, error);
    }
  }


  /** POST middleware. */
  postWeeklyAvailability(req, res) {
    return this.save(req, res, "weekly");
  }


  /** POST middleware. */
  postDateAvailability(req, res) {
    return this.save(req, res, "date");
  }


  /** POST middleware. */
  deleteDateAvailability(req, res) {
    return this.save(req, res, "delete");
  }
}

module.exports = {
  AvailabilityController
};
