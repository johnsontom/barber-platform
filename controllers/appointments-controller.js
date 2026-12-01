"use strict";

/** @file HTTP handlers and route registration for appointments. */
const Appointment = require("../models/bookings/appointment");
const crypto = require("crypto");
const express = require("express");
const {
  formToken,
  csrf,
  writeLimit
} = require("../middleware/platform-security");
const {
  createGoogleRouting
} = require("../services/location/google-routing-service");
const {
  BookingError,
  homeConfig,
  validateAddress,
  rejectQuoteOverrides
} = require("../services/bookings/home-visit-service");
const {
  QUOTE_COLUMNS,
  QUOTE_LIFETIME_MS,
  prepareHomeQuote,
  quoteForBrowser,
  saveQuote,
  pricingSignature
} = require("../services/bookings/booking-quote-service");
const {
  createBarberAppointmentEmailRouter,
  EMAIL_NOTICES
} = require("../routes/barber-appointment-email");
const {
  paginateAppointmentLists
} = require("../utils/appointment-pagination");
const {
  OPENING_HOURS_LABEL,
  formatDateOnly,
  parseDateOnly,
  parseDateTimeLocal,
  toMysqlDateTime,
  positiveInteger,
  loadBookingContext,
  getAvailableSlots,
  findSlot,
  parseBookingReference
} = require("../services/bookings/appointment-service");
const CANCELLABLE_STATUSES = ["pending", "confirmed", "awaiting_payment"];
function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}
function sameDay(first, second) {
  return formatDateOnly(first) === formatDateOnly(second);
}
function decorateAppointment(row, now = new Date()) {
  return Appointment.fromRow(row).toView(now);
}


/** Appointment HTTP controller. Request data stays local to each handler. */
class AppointmentController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireLogin,
    requireBarber,
    routing = createGoogleRouting(),
    configForSalon = homeConfig,
    payments = null,
    mailer
  }) {
    this.getPool = getPool;
    this.requireLogin = requireLogin;
    this.requireBarber = requireBarber;
    this.mailer = mailer;
    this.routing = routing;
    this.configForSalon = configForSalon;
    this.payments = payments;
    this.buildBookingView = this.buildBookingView.bind(this);
    this.renderBooking = this.renderBooking.bind(this);
    this.findFirstBookableSalon = this.findFirstBookableSalon.bind(this);
    this.useMiddleware = this.useMiddleware.bind(this);
    this.getBooking = this.getBooking.bind(this);
    this.postBookingHomeLocation = this.postBookingHomeLocation.bind(this);
    this.postBookingHomeQuote = this.postBookingHomeQuote.bind(this);
    this.postBooking = this.postBooking.bind(this);
    this.getAppointments = this.getAppointments.bind(this);
    this.getAppointmentsManageFind = this.getAppointmentsManageFind.bind(this);
    this.getAppointmentsManage = this.getAppointmentsManage.bind(this);
    this.getAppointmentsByIdConfirmation = this.getAppointmentsByIdConfirmation.bind(this);
    this.postAppointmentsByIdCustomerCancel = this.postAppointmentsByIdCustomerCancel.bind(this);
    this.postAppointmentsByIdStatus = this.postAppointmentsByIdStatus.bind(this);
    this.router = express.Router();
    this.protectWrite = this.payments ? [writeLimit(), csrf] : [];
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use(createBarberAppointmentEmailRouter({
      getPool: this.getPool,
      requireBarber: this.requireBarber,
      mailer: this.mailer
    }));
    this.router.use(["/booking", "/appointments"], this.useMiddleware);
    this.router.get("/booking", this.requireLogin, this.getBooking);
    this.router.post("/booking/home-location", this.requireLogin, this.postBookingHomeLocation);
    this.router.post("/booking/home-quote", this.requireLogin, this.postBookingHomeQuote);
    this.router.post("/booking", this.requireLogin, this.postBooking);
    this.router.get("/appointments", this.requireLogin, this.getAppointments);
    this.router.get("/appointments/manage/find", this.requireBarber, this.getAppointmentsManageFind);
    this.router.get("/appointments/manage", this.requireBarber, this.getAppointmentsManage);
    this.router.get("/appointments/:id/confirmation", this.requireLogin, this.getAppointmentsByIdConfirmation);
    this.router.post("/appointments/:id/customer-cancel", this.requireLogin, ...this.protectWrite, this.postAppointmentsByIdCustomerCancel);
    this.router.post("/appointments/:id/status", this.requireBarber, ...this.protectWrite, this.postAppointmentsByIdStatus);
  }


  /** Load eligible treatments, staff, available slots, and prices for the selected booking. */
  async buildBookingView(connection, {
    salonId,
    serviceId,
    barberId,
    dateValue,
    bookingType = "salon"
  }) {
    const context = await loadBookingContext(connection, {
      salonId,
      serviceId,
      barberId
    });
    if (!context) {
      return null;
    }
    const selectedService = context.selectedService || (!serviceId && context.services.length === 1 ? context.services[0] : null);
    const selectedBarber = context.selectedBarber || (!barberId && context.barbers.length === 1 ? context.barbers[0] : null);
    const chosenDate = parseDateOnly(dateValue) ? dateValue : formatDateOnly(new Date());
    let slots = [];
    let barberHoursLabel = null;
    let duration = selectedService ? Number(selectedService.duration_minutes) : null;
    if (selectedService && selectedBarber) {
      const availability = await getAvailableSlots(connection, {
        salonId,
        serviceId: selectedService.id,
        barberId: selectedBarber.id,
        dateValue: chosenDate,
        bookingType
      });
      slots = availability.slots;
      duration = availability.duration || duration;
      const formatMinutes = minutes => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
      barberHoursLabel = bookingType === "home" && availability.shift?.source === "default" ? "Home visits accept arrival requests throughout the day. The full journey is checked before booking." : availability.shift ? `${bookingType === "home" ? "Home appointment hours" : context.staff_singular + " shift"}: ${formatMinutes(availability.shift.openMinutes)} to ${formatMinutes(availability.shift.closeMinutes)}` : "This " + context.staff_singular.toLowerCase() + " is off on the selected date.";
    }
    const today = new Date();
    let homeEnabled = false;
    let homeCoverageMiles = null;
    let homeUnavailable = null;
    try {
      const config = this.configForSalon(context.salon);
      homeCoverageMiles = config.maxRoundTripMiles;
      homeEnabled = config.enabled && Boolean(config.origin);
      if (!homeEnabled && bookingType === "home") homeUnavailable = "This salon is not accepting home visits right now.";
    } catch (error) {
      homeUnavailable = error.message;
    }
    return {
      ...context,
      fee: this.payments && selectedService ? await this.payments.fee(connection, bookingType, selectedService.price) : null,
      bookingType,
      homeEnabled,
      homeCoverageMiles,
      homeUnavailable,
      selectedService,
      selectedBarber,
      dateValue: chosenDate,
      slots,
      duration,
      barberHoursLabel,
      openingHoursLabel: OPENING_HOURS_LABEL,
      todayValue: formatDateOnly(today),
      maxDateValue: formatDateOnly(addDays(today, 84))
    };
  }


  /** Render the booking form with its token, selected options, and validation feedback. */
  renderBooking(req, res, view, {
    status = 200,
    error = null,
    notes = "",
    address = ""
  } = {}) {
    if (!req.session.bookingToken) {
      req.session.bookingToken = crypto.randomBytes(32).toString("hex");
    }
    return res.status(status).render("booking", {
      title: "Book an appointment | Barber Platform",
      user: req.session.user,
      bookingToken: req.session.bookingToken,
      platformToken: formToken(req),
      form: {
        notes,
        address
      },
      error,
      ...view
    });
  }


  /** Find an active salon with a treatment and eligible staff for the generic booking link. */
  async findFirstBookableSalon(connection) {
    const [rows] = await connection.execute(`SELECT s.id
       FROM salons s
       JOIN service_categories c ON c.slug = s.category_slug
       WHERE s.status = 'active' AND c.enabled = 1
         AND EXISTS (
           SELECT 1 FROM services sv WHERE sv.salon_id = s.id
         )
         AND EXISTS (
           SELECT 1 FROM salon_barbers sb WHERE sb.salon_id = s.id
         )
       ORDER BY s.id ASC
       LIMIT 1`);
    return rows.length ? Number(rows[0].id) : null;
  }


  /** USE middleware. */
  useMiddleware(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }


  /** GET /booking. */
  async getBooking(req, res) {
    if (req.session.user.role !== "customer") {
      return res.status(403).send("Only customer accounts can make bookings.");
    }
    try {
      const db = this.getPool();
      const serviceId = positiveInteger(req.query.service_id);
      const barberId = positiveInteger(req.query.barber_id);
      let salonId = positiveInteger(req.query.salon_id);
      if (serviceId !== null) {
        const [serviceRows] = await db.execute(`SELECT salon_id FROM services WHERE id = ? LIMIT 1`, [serviceId]);
        if (!serviceRows.length) {
          return res.status(404).send("That treatment is unavailable.");
        }
        const serviceSalonId = Number(serviceRows[0].salon_id);
        if (salonId !== null && salonId !== serviceSalonId) {
          return res.status(400).send("That treatment does not belong to the selected salon.");
        }
        salonId = serviceSalonId;
      }
      if (salonId === null) {
        salonId = await this.findFirstBookableSalon(db);
        if (salonId === null) {
          return res.status(400).send("No enabled salons have both treatments and team profiles available yet.");
        }
        return res.redirect(`/booking?salon_id=${salonId}`);
      }
      const view = await this.buildBookingView(db, {
        salonId,
        serviceId,
        barberId,
        dateValue: req.query.date,
        bookingType: req.query.booking_type === "home" ? "home" : "salon"
      });
      if (!view) {
        return res.status(404).send("Salon not found or unavailable.");
      }
      let error = null;
      if (!view.services.length) {
        error = "This salon has no treatments available for booking yet.";
      } else if (serviceId !== null && !view.selectedService) {
        error = "That treatment does not belong to this salon.";
      } else if (!view.barberOptions.length) {
        error = "This salon has no team profiles yet, so online booking is closed.";
      } else if (view.selectedService && !view.barbers.length) {
        error = "No " + view.staff_plural.toLowerCase() + " currently offer this treatment. Choose another treatment or contact the salon.";
      } else if (barberId !== null && view.selectedService && !view.selectedBarber) {
        error = "That " + view.staff_singular.toLowerCase() + " does not offer the selected treatment. Choose an available team member below.";
      }
      return this.renderBooking(req, res, view, {
        error
      });
    } catch (error) {
      console.error("Booking form error:", error);
      return res.status(500).send("Unable to load the booking form.");
    }
  }


  /** POST /booking/home-location. */
  async postBookingHomeLocation(req, res) {
    res.set("Cache-Control", "no-store");
    if (req.session.user.role !== "customer") return res.status(403).json({
      error: "Only customer accounts can book home visits."
    });
    if (!req.session.bookingToken || req.body.booking_token !== req.session.bookingToken) {
      return res.status(409).json({
        error: "This booking form has expired. Reload the page."
      });
    }
    const {
      latitude,
      longitude
    } = req.body;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      return res.status(400).json({
        error: "Your location is invalid. Try again, or enter your address manually."
      });
    }
    if (Date.now() - (req.session.lastHomeLocationAt || 0) < 2000) {
      return res.status(429).json({
        error: "Please wait a moment before using your location again."
      });
    }
    req.session.lastHomeLocationAt = Date.now();
    try {
      const salonId = positiveInteger(req.body.salon_id);
      const serviceId = positiveInteger(req.body.service_id);
      const barberId = positiveInteger(req.body.barber_id);
      if (!salonId || !serviceId || !barberId) throw new BookingError("Choose a salon, treatment and barber.");
      const context = await loadBookingContext(this.getPool(), {
        salonId,
        serviceId,
        barberId
      });
      if (!context?.selectedService || !context.selectedBarber) {
        throw new BookingError("Choose a barber who offers the selected treatment at this salon.");
      }
      if (!this.configForSalon(context.salon).enabled) throw new BookingError("This salon is not accepting home visits.", 403, "disabled");
      const result = await this.routing.reverseGeocode({
        latitude,
        longitude
      });
      return res.json({
        address: validateAddress(result.address)
      });
    } catch (error) {
      return res.status(error instanceof BookingError ? error.status : 503).json({
        error: error instanceof BookingError ? error.message : "We could not find your address. Try again, or enter it manually."
      });
    }
  }


  /** POST /booking/home-quote. */
  async postBookingHomeQuote(req, res) {
    res.set("Cache-Control", "no-store");
    if (req.session.user.role !== "customer") return res.status(403).json({
      error: "Only customer accounts can book home visits."
    });
    if (!req.session.bookingToken || req.body.booking_token !== req.session.bookingToken) {
      return res.status(409).json({
        error: "This booking form has expired. Reload the page."
      });
    }
    // Limit accidental repeated requests; route estimates are never cached/reused.
    if (Date.now() - (req.session.lastHomeQuoteAt || 0) < 2000) {
      return res.status(429).json({
        error: "Please wait a moment before checking another arrival time."
      });
    }
    req.session.lastHomeQuoteAt = Date.now();
    delete req.session.homeQuote;
    try {
      rejectQuoteOverrides(req.body);
      const salonId = positiveInteger(req.body.salon_id);
      const serviceId = positiveInteger(req.body.service_id);
      const barberId = positiveInteger(req.body.barber_id);
      if (!salonId || !serviceId || !barberId) throw new BookingError("Choose a salon, treatment and barber.");
      const quote = await prepareHomeQuote(this.getPool(), {
        salonId,
        serviceId,
        barberId,
        appointmentValue: String(req.body.appointment_at || ""),
        address: req.body.service_address,
        routing: this.routing,
        configForSalon: this.configForSalon
      });
      const id = crypto.randomBytes(24).toString("hex");
      const fee = this.payments ? await this.payments.fee(this.getPool(), "home", quote.servicePence / 100, quote.feePence) : null;
      req.session.homeQuote = {
        id,
        createdAt: Date.now(),
        salonId,
        serviceId,
        barberId,
        appointmentValue: String(req.body.appointment_at),
        enteredAddress: quote.enteredAddress,
        totalPence: quote.totalPence,
        pricingSignature: quote.pricingSignature,
        feeSignature: fee?.signature
      };
      return req.session.save(error => {
        if (error) return res.status(503).json({
          error: "We could not save the quote. Please check this time again."
        });
        return res.json({
          quoteId: id,
          ...quoteForBrowser(quote),
          ...(fee ? {
            feeSignature: fee.signature,
            platformFee: fee.platformFee,
            grandTotal: fee.grandTotal,
            payNow: fee.payNow,
            salonPayable: fee.salonPayable
          } : {})
        });
      });
    } catch (error) {
      return res.status(error instanceof BookingError ? error.status : 503).json({
        error: error instanceof BookingError ? error.message : "We could not verify this home visit. Please try again later."
      });
    }
  }


  /** POST /booking. */
  async postBooking(req, res) {
    if (req.session.user.role !== "customer") {
      return res.status(403).send("Only customer accounts can make bookings.");
    }
    const serviceId = positiveInteger(req.body.service_id);
    const barberId = positiveInteger(req.body.barber_id);
    const appointmentValue = String(req.body.appointment_at || "").trim();
    const notes = String(req.body.notes || "").trim();
    const token = String(req.body.booking_token || "");
    const savedToken = req.session.bookingToken;
    const bookingType = String(req.body.booking_type || "salon");
    if (!["salon", "home"].includes(bookingType)) return res.status(400).send("Choose salon or home service.");
    try {
      rejectQuoteOverrides(req.body);
    } catch (error) {
      return res.status(400).send(error.message);
    }
    const db = this.getPool();
    if (serviceId === null) {
      return res.status(400).send("Please choose a treatment.");
    }
    if (barberId === null) {
      return res.status(400).send("Please choose a team member.");
    }
    let serviceRows;
    try {
      [serviceRows] = await db.execute(`SELECT sv.id, sv.salon_id
         FROM services sv
         JOIN salons s ON s.id = sv.salon_id
         JOIN service_categories c ON c.slug = s.category_slug
         WHERE sv.id = ? AND s.status = 'active' AND c.enabled = 1
         LIMIT 1`, [serviceId]);
    } catch (error) {
      console.error("Booking service lookup error:", error);
      return res.status(500).send("Unable to check that treatment right now.");
    }
    if (!serviceRows.length) {
      return res.status(400).send("That treatment is unavailable.");
    }
    const salonId = Number(serviceRows[0].salon_id);
    const appointmentDate = parseDateTimeLocal(appointmentValue);
    const dateValue = appointmentDate ? formatDateOnly(appointmentDate) : "";
    const renderFailure = async (status, message) => {
      try {
        const view = await this.buildBookingView(db, {
          salonId,
          serviceId,
          barberId,
          dateValue,
          bookingType
        });
        if (!view) {
          return res.status(status).send(message);
        }
        return this.renderBooking(req, res, view, {
          status,
          error: message,
          notes,
          address: typeof req.body.service_address === "string" ? req.body.service_address : ""
        });
      } catch (error) {
        console.error("Booking error page failed:", error);
        return res.status(status).send(message);
      }
    };
    if (!token || !savedToken || token !== savedToken) {
      return renderFailure(409, "This booking form has expired or was already submitted. Please request the time again.");
    }
    if (!appointmentDate) {
      return renderFailure(400, "Please choose a valid appointment time.");
    }
    if (appointmentDate <= new Date()) {
      return renderFailure(400, "Choose a time in the future.");
    }
    if (notes.length > 1000) {
      return renderFailure(400, "Notes must be 1,000 characters or fewer.");
    }
    let homeQuote = null;
    if (bookingType === "home") {
      try {
        const saved = req.session.homeQuote;
        const enteredAddress = validateAddress(req.body.service_address);
        if (!saved || saved.id !== req.body.home_quote_id || Date.now() - saved.createdAt > QUOTE_LIFETIME_MS || saved.salonId !== salonId || saved.serviceId !== serviceId || saved.barberId !== barberId || saved.appointmentValue !== appointmentValue || saved.enteredAddress !== enteredAddress) {
          throw new BookingError("Check this address and arrival time again to review a current quote.", 409, "quote_expired");
        }
        // Always make fresh road/traffic requests before saving. Browser-supplied
        // prices, coordinates, durations and fees never enter the calculation.
        homeQuote = await prepareHomeQuote(db, {
          salonId,
          serviceId,
          barberId,
          appointmentValue,
          address: enteredAddress,
          routing: this.routing,
          configForSalon: this.configForSalon
        });
        if (homeQuote.totalPence !== saved.totalPence || homeQuote.pricingSignature !== saved.pricingSignature) {
          throw new BookingError("The quote has changed. Check the arrival time again and review the updated price.", 409, "quote_changed");
        }
      } catch (error) {
        return renderFailure(error instanceof BookingError ? error.status : 503, error instanceof BookingError ? error.message : "We could not verify the road journey. Try again later.");
      }
    }
    let connection;
    let lockKey = null;
    let lockAcquired = false;
    try {
      connection = await db.getConnection();
      lockKey = `barber-booking:${salonId}:${dateValue}`;
      const [lockRows] = await connection.execute(`SELECT GET_LOCK(?, 8) AS acquired`, [lockKey]);
      lockAcquired = Number(lockRows[0].acquired) === 1;
      if (!lockAcquired) {
        return renderFailure(503, "The booking desk is busy right now. Please try that time again.");
      }

      // Start the transaction after the lock so the read snapshot includes the
      // previous request's commit. The barber row lock also serializes home
      // journeys against bookings on other dates before the diary is read.
      await connection.beginTransaction();
      // Keep the departure address/status stable through quote revalidation and insertion.
      await connection.execute(`SELECT id FROM salons WHERE id = ? FOR SHARE`, [salonId]);
      // Serialize new bookings against the admin category switch, and use a
      // current read if the switch changed after the initial treatment lookup.
      const [[category]] = await connection.execute(`SELECT c.enabled FROM service_categories c
        JOIN salons s ON s.category_slug = c.slug WHERE s.id = ? FOR SHARE`, [salonId]);
      if (!category || Number(category.enabled) !== 1) {
        await connection.rollback();
        return res.status(409).send("This business category is not accepting new bookings right now.");
      }
      await connection.execute(`SELECT id FROM services WHERE id = ? FOR UPDATE`, [serviceId]);
      // Rota edits take the same barber row lock before checking future bookings.
      await connection.execute(`SELECT id FROM salon_barbers WHERE id = ? FOR UPDATE`, [barberId]);
      const context = await loadBookingContext(connection, {
        salonId,
        serviceId,
        barberId
      });
      if (!context?.selectedService || !context.selectedBarber) {
        await connection.rollback();
        return renderFailure(409, "This team member no longer offers the selected treatment. Choose a treatment and an eligible team member.");
      }
      if (homeQuote && pricingSignature(context, this.configForSalon(context.salon)) !== homeQuote.pricingSignature) {
        await connection.rollback();
        return renderFailure(409, "The treatment, salon address or home-visit settings have changed. Check the arrival time and quote again.");
      }
      const fee = this.payments ? await this.payments.fee(connection, bookingType, context.selectedService.price, homeQuote?.feePence || 0, true) : null;
      if (fee && (req.body.fee_signature !== fee.signature || bookingType === "home" && req.session.homeQuote?.feeSignature !== fee.signature)) {
        await connection.rollback();
        return renderFailure(409, "The platform fee settings changed. Reload the booking page and review the price again.");
      }
      const availability = await getAvailableSlots(connection, {
        salonId,
        serviceId,
        barberId,
        dateValue,
        appointmentValue,
        proposedSchedule: homeQuote?.schedule,
        bookingType
      });
      const slot = findSlot(availability.slots, appointmentValue);
      if (!slot || !slot.available) {
        await connection.rollback();
        return renderFailure(409, "That time is no longer available. Please choose another slot.");
      }
      const [result] = await connection.execute(`INSERT INTO appointments
           (customer_id, salon_id, service_id, barber_id,
            appointment_at, status, notes)
         VALUES (?, ?, ?, ?, ?, 'pending', ?)`, [req.session.user.id, salonId, serviceId, barberId, toMysqlDateTime(appointmentDate), notes || null]);
      await saveQuote(connection, {
        appointmentId: result.insertId,
        token: savedToken,
        appointmentDate,
        duration: availability.duration,
        price: context.selectedService.price,
        homeQuote
      });
      if (fee?.feePence) {
        await this.payments.reserve(connection, {
          appointmentId: result.insertId,
          customerId: req.session.user.id,
          bookingType,
          fee,
          reservedStart: homeQuote?.schedule.reservedStart || appointmentDate
        });
        await connection.execute("UPDATE appointments SET status='awaiting_payment' WHERE id=?", [result.insertId]);
      }
      await connection.commit();
      delete req.session.bookingToken;
      delete req.session.homeQuote;
      req.session.save(saveError => {
        if (saveError) {
          console.error("Booking session save error:", saveError);
        }
        res.redirect(fee?.feePence ? `/appointments/${result.insertId}/payment` : `/appointments/${result.insertId}/confirmation?created=1`);
      });
      return undefined;
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("Booking rollback error:", rollbackError);
        }
      }
      if (error.code === "ER_DUP_ENTRY") {
        return renderFailure(409, "This booking request was already submitted. Check My appointments.");
      }
      if (error.status) return renderFailure(error.status, error.message);
      console.error("Create booking error:", {
        code: error.code
      });
      return res.status(500).send("Unable to create your booking. Please try again.");
    } finally {
      if (connection && lockKey && lockAcquired) {
        try {
          await connection.execute(`SELECT RELEASE_LOCK(?)`, [lockKey]);
        } catch (releaseError) {
          console.error("Booking lock release error:", releaseError);
        }
      }
      if (connection) {
        connection.release();
      }
    }
  }


  /** GET /appointments. */
  async getAppointments(req, res) {
    if (req.session.user.role !== "customer") {
      return res.redirect("/appointments/manage");
    }
    try {
      const db = this.getPool();
      const [rows] = await db.execute(`SELECT
           a.id,
           a.appointment_at,
           a.status,
           ${QUOTE_COLUMNS},
           a.notes,
           a.barber_id,
           s.name AS salon_name,
           s.address AS salon_address,
           s.city AS salon_city,
           sv.name AS service_name,
           sv.price AS service_price,
           sv.duration_minutes,
           b.full_name AS barber_name
         FROM appointments a
         JOIN salons s ON s.id = a.salon_id
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         LEFT JOIN salon_barbers b ON b.id = a.barber_id
         WHERE a.customer_id = ?
         ORDER BY a.appointment_at DESC, a.id DESC`, [req.session.user.id]);
      const now = new Date();
      const appointments = rows.map(row => decorateAppointment(row, now));
      const upcoming = appointments.filter(item => CANCELLABLE_STATUSES.includes(item.status) && item.endsAt >= now).sort((first, second) => first.startsAt - second.startsAt);
      const past = appointments.filter(item => item.status === "completed" || CANCELLABLE_STATUSES.includes(item.status) && item.endsAt < now).sort((first, second) => second.startsAt - first.startsAt);
      const cancelled = appointments.filter(item => item.status === "cancelled").sort((first, second) => second.startsAt - first.startsAt);
      const counts = {
        upcoming: upcoming.length,
        past: past.length,
        cancelled: cancelled.length,
        completed: past.filter(item => item.status === "completed").length
      };
      const lists = paginateAppointmentLists({
        upcoming,
        past,
        cancelled
      }, req.query, {
        pathname: "/appointments",
        anchors: {
          upcoming: "upcoming",
          past: "history",
          cancelled: "cancelled"
        }
      });
      return res.render("appointments", {
        title: "My appointments | Barber Platform",
        user: req.session.user,
        platformToken: formToken(req),
        upcoming: lists.sections.upcoming,
        past: lists.sections.past,
        cancelled: lists.sections.cancelled,
        counts,
        pagination: lists.pagination,
        searchQuery: lists.searchQuery,
        matchedCount: lists.matchedCount,
        notice: req.query.cancelled ? "cancelled" : req.query.created ? "created" : null,
        error: req.query.error || null
      });
    } catch (error) {
      console.error("Customer appointments error:", error);
      return res.status(500).send("Unable to load your appointments.");
    }
  }


  /** GET /appointments/manage/find. */
  async getAppointmentsManageFind(req, res) {
    const reference = typeof req.query.reference === "string" ? req.query.reference.slice(0, 40).trim() : "";
    const id = parseBookingReference(req.query.reference);
    const searchError = reason => res.redirect(`/appointments/manage?${new URLSearchParams({
      reference,
      reference_error: reason
    })}`);
    if (!id) return searchError("invalid");
    try {
      const [rows] = await this.getPool().execute(`SELECT a.id FROM appointments a JOIN salons s ON s.id = a.salon_id
         WHERE a.id = ? AND s.owner_id = ? LIMIT 1`, [id, req.session.user.id]);
      if (!rows.length) return searchError("not_found");
      return res.redirect(`/appointments/${rows[0].id}/confirmation`);
    } catch (error) {
      console.error("Appointment reference lookup error:", {
        code: error.code
      });
      return res.status(500).send("Unable to find this appointment. Please try again.");
    }
  }


  /** GET /appointments/manage. */
  async getAppointmentsManage(req, res) {
    try {
      const db = this.getPool();
      const [rows] = await db.execute(`SELECT
           a.id,
           a.appointment_at,
           a.status,
           ${QUOTE_COLUMNS},
           a.notes,
           a.barber_id,
           a.barber_email_sent_at,
           a.barber_email_recipient,
           c.full_name AS customer_name,
           c.email AS customer_email,
           s.id AS salon_id,
           s.name AS salon_name,
           sv.name AS service_name,
           sv.price AS service_price,
           sv.duration_minutes,
           b.full_name AS barber_name,
           b.email AS barber_email
         FROM appointments a
         JOIN salons s ON s.id = a.salon_id
         JOIN users c ON c.id = a.customer_id
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         LEFT JOIN salon_barbers b ON b.id = a.barber_id
         WHERE s.owner_id = ?
         ORDER BY a.appointment_at ASC, a.id ASC`, [req.session.user.id]);
      const now = new Date();
      const sections = {
        pending: [],
        today: [],
        upcoming: [],
        ongoing: [],
        past: [],
        completed: [],
        cancelled: []
      };
      for (const row of rows) {
        const appointment = decorateAppointment(row, now);
        if (appointment.status === "pending" || appointment.status === "awaiting_payment") {
          sections.pending.push(appointment);
        } else if (appointment.status === "cancelled") {
          sections.cancelled.push(appointment);
        } else if (appointment.status === "completed") {
          sections.completed.push(appointment);
        } else if (appointment.status === "confirmed") {
          if (now >= appointment.startsAt && now < appointment.endsAt) {
            sections.ongoing.push(appointment);
          } else if (appointment.startsAt > now && appointment.isToday) {
            sections.today.push(appointment);
          } else if (appointment.startsAt > now) {
            sections.upcoming.push(appointment);
          } else {
            sections.past.push(appointment);
          }
        }
      }
      sections.pending.sort((first, second) => first.startsAt - second.startsAt);
      sections.today.sort((first, second) => first.startsAt - second.startsAt);
      sections.upcoming.sort((first, second) => first.startsAt - second.startsAt);
      sections.ongoing.sort((first, second) => first.startsAt - second.startsAt);
      sections.past.sort((first, second) => second.startsAt - first.startsAt);
      sections.completed.sort((first, second) => second.startsAt - first.startsAt);
      sections.cancelled.sort((first, second) => second.startsAt - first.startsAt);
      const total = rows.length;
      const pendingCount = sections.pending.length;
      const activeCount = sections.today.length + sections.upcoming.length + sections.ongoing.length;
      const lists = paginateAppointmentLists(sections, req.query, {
        pathname: "/appointments/manage",
        anchors: Object.fromEntries(Object.keys(sections).map(key => [key, `appointments-${key}`]))
      });
      const groups = [{
        key: "pending",
        eyebrow: "Action needed",
        title: "Pending requests",
        description: "These bookings are waiting for your decision.",
        items: sections.pending
      }, {
        key: "ongoing",
        eyebrow: "In the chair",
        title: "Happening now",
        description: "Confirmed appointments currently within their scheduled time.",
        items: sections.ongoing
      }, {
        key: "today",
        eyebrow: "Today",
        title: "Today's confirmed appointments",
        description: "Confirmed visits still to come today.",
        items: sections.today
      }, {
        key: "upcoming",
        eyebrow: "Later",
        title: "Upcoming appointments",
        description: "Confirmed bookings scheduled for another day.",
        items: sections.upcoming
      }, {
        key: "past",
        eyebrow: "Needs closing",
        title: "Past appointments",
        description: "Confirmed visits whose time has passed. Mark them completed to close the diary.",
        items: sections.past
      }, {
        key: "completed",
        eyebrow: "History",
        title: "Completed appointments",
        description: "Visits that have been marked completed.",
        items: sections.completed
      }, {
        key: "cancelled",
        eyebrow: "History",
        title: "Cancelled appointments",
        description: "Cancelled bookings kept for reference.",
        items: sections.cancelled
      }];
      return res.render("manage-appointments", {
        title: "Manage appointments | Barber Platform",
        user: req.session.user,
        platformToken: formToken(req),
        sections: lists.sections,
        groups: groups.map(group => ({
          ...group,
          items: lists.sections[group.key],
          pagination: lists.pagination[group.key]
        })),
        searchQuery: lists.searchQuery,
        matchedCount: lists.matchedCount,
        total,
        pendingCount,
        activeCount,
        referenceValue: typeof req.query.reference === "string" ? req.query.reference.slice(0, 40) : "",
        referenceError: req.query.reference_error === "invalid" ? "Enter a valid reference, for example BP-0001 or #1." : req.query.reference_error === "not_found" ? "No appointment found for that reference in your salons. Check the reference and try again." : null,
        updated: req.query.updated || null,
        barberEmailNotice: typeof req.query.barber_email === "string" && Object.hasOwn(EMAIL_NOTICES, req.query.barber_email) ? EMAIL_NOTICES[req.query.barber_email] : null
      });
    } catch (error) {
      console.error("Appointment dashboard error:", error);
      return res.status(500).send("Unable to load appointments.");
    }
  }


  /** GET /appointments/:id/confirmation. */
  async getAppointmentsByIdConfirmation(req, res) {
    const id = positiveInteger(req.params.id);
    if (id === null) {
      return res.status(400).send("Invalid booking reference.");
    }
    try {
      const db = this.getPool();
      const [rows] = await db.execute(`SELECT
           a.id,
           a.customer_id,
           a.appointment_at,
           a.status,
           ${QUOTE_COLUMNS},
           a.notes,
           s.id AS salon_id,
           s.name AS salon_name,
           s.address AS salon_address,
           s.city AS salon_city,
           s.owner_id,
           sv.name AS service_name,
           sv.price AS service_price,
           sv.duration_minutes,
           b.full_name AS barber_name,
           c.full_name AS customer_name,
           c.email AS customer_email
         FROM appointments a
         JOIN salons s ON s.id = a.salon_id
         JOIN services sv ON sv.id = a.service_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         LEFT JOIN salon_barbers b ON b.id = a.barber_id
         JOIN users c ON c.id = a.customer_id
         WHERE a.id = ?
         LIMIT 1`, [id]);
      if (!rows.length) {
        return res.status(404).send("Booking not found.");
      }
      const user = req.session.user;
      const ownsBooking = Number(rows[0].customer_id) === Number(user.id);
      const ownsSalon = Number(rows[0].owner_id) === Number(user.id);
      if (user.role !== "admin" && !ownsBooking && !ownsSalon) {
        return res.status(403).send("You cannot view that booking.");
      }
      const appointment = decorateAppointment(rows[0]);
      return res.render("appointment-confirmation", {
        title: `${appointment.reference} | Barber Platform`,
        user,
        appointment,
        payment: this.payments ? await this.payments.details(id, user) : null,
        platformToken: formToken(req),
        isCustomer: ownsBooking,
        notice: req.query.created ? "created" : req.query.cancelled ? "cancelled" : null
      });
    } catch (error) {
      console.error("Booking confirmation error:", error);
      return res.status(500).send("Unable to load that booking.");
    }
  }


  /** POST /appointments/:id/customer-cancel. */
  async postAppointmentsByIdCustomerCancel(req, res) {
    if (req.session.user.role !== "customer") {
      return res.status(403).send("Only customers can cancel their bookings.");
    }
    const id = positiveInteger(req.params.id);
    if (id === null) {
      return res.status(400).send("Invalid booking.");
    }
    try {
      if (this.payments) {
        await this.payments.cancel(id, req.session.user);
        return res.redirect(`/appointments/${id}/confirmation?cancelled=1`);
      }
      const db = this.getPool();
      const [result] = await db.execute(`UPDATE appointments
         SET status = 'cancelled'
         WHERE id = ?
           AND customer_id = ?
           AND status IN ('pending', 'confirmed')
           AND appointment_at > ?`, [id, req.session.user.id, toMysqlDateTime(new Date())]);
      if (!result.affectedRows) {
        return res.redirect("/appointments?error=cancel");
      }
      const returnTo = req.body.return_to === "confirmation" ? `/appointments/${id}/confirmation?cancelled=1` : "/appointments?cancelled=1";
      return res.redirect(returnTo);
    } catch (error) {
      if (error.status) return res.status(error.status).send(error.message);
      console.error("Customer appointment cancellation error:", error);
      return res.status(500).send("Unable to cancel this appointment.");
    }
  }


  /** POST /appointments/:id/status. */
  async postAppointmentsByIdStatus(req, res) {
    const id = positiveInteger(req.params.id);
    const status = String(req.body.status || "");
    const allowedFrom = {
      confirmed: ["pending"],
      cancelled: ["pending", "confirmed"],
      completed: ["confirmed"]
    };
    if (id === null) {
      return res.status(400).send("Invalid appointment ID.");
    }
    if (!Object.prototype.hasOwnProperty.call(allowedFrom, status)) {
      return res.status(400).send("Invalid appointment status.");
    }
    try {
      if (this.payments && status === "cancelled") {
        await this.payments.cancel(id, req.session.user);
        return res.redirect(`/appointments/manage?updated=cancelled`);
      }
      const db = this.getPool();
      const previousStatuses = allowedFrom[status];
      const placeholders = previousStatuses.map(() => "?").join(", ");
      const [result] = await db.execute(`UPDATE appointments a
         JOIN salons s ON s.id = a.salon_id
         LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
         SET a.status = ?
         WHERE a.id = ?
           AND s.owner_id = ?
           AND a.status IN (${placeholders})
           AND (q.booking_type IS NULL OR q.booking_type = 'salon' OR ? != 'completed' OR q.reserved_end <= ?)`, [status, id, req.session.user.id, ...previousStatuses, status, toMysqlDateTime(new Date())]);
      if (!result.affectedRows) {
        return res.status(409).send("That booking was not found, is not yours, has already changed, or the home visit's reserved journey has not finished.");
      }
      return res.redirect(`/appointments/manage?updated=${status}`);
    } catch (error) {
      if (error.status) return res.status(error.status).send(error.message);
      console.error("Appointment status update error:", error);
      return res.status(500).send("Unable to update appointment.");
    }
  }
}

module.exports = {
  AppointmentController
};
