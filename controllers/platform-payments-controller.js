"use strict";

/** @file HTTP handlers and route registration for platform payments. */
const express = require("express");
const {
  formToken,
  csrf,
  writeLimit,
  errorCode
} = require("../middleware/platform-security");
const {
  positiveInteger
} = require("../services/bookings/appointment-service");
function webhookHandler({
  provider,
  payments
}) {
  return async (req, res) => {
    let event;
    try {
      event = provider.verifyWebhook(req.body, req.get("stripe-signature"));
    } catch {
      return res.status(400).send("Invalid Stripe webhook.");
    }
    try {
      await payments.handleWebhook(event);
      return res.json({
        received: true
      });
    } catch (error) {
      console.error("Stripe event processing failed:", {
        code: errorCode(error)
      });
      return res.status(503).send("Please retry this event.");
    }
  };
}


/** Payment HTTP controller. Request data stays local to each handler. */
class PaymentController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    payments,
    provider,
    requireLogin
  }) {
    this.getPool = getPool;
    this.payments = payments;
    this.provider = provider;
    this.requireLogin = requireLogin;
    this.useAppointmentsByIdPayment = this.useAppointmentsByIdPayment.bind(this);
    this.getAppointmentsByIdPayment = this.getAppointmentsByIdPayment.bind(this);
    this.postAppointmentsByIdPayment = this.postAppointmentsByIdPayment.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** USE /appointments/:id/payment. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use("/appointments/:id/payment", this.requireLogin, this.useAppointmentsByIdPayment);
    this.router.get("/appointments/:id/payment", this.getAppointmentsByIdPayment);
    this.router.post("/appointments/:id/payment", writeLimit(), csrf, this.postAppointmentsByIdPayment);
  }
  useAppointmentsByIdPayment(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }


  /** GET /appointments/:id/payment. */
  async getAppointmentsByIdPayment(req, res) {
    try {
      const id = positiveInteger(req.params.id);
      if (!id) return res.sendStatus(404);
      let payment = await this.payments.details(id, req.session.user);
      if (!payment) return res.sendStatus(404);
      // Return query parameters are only hints to retrieve the provider record.
      if (payment.checkout_session_id && payment.status !== "paid" && this.provider.ready) {
        await this.payments.processCheckout(await this.provider.checkout(payment.checkout_session_id));
        payment = await this.payments.details(id, req.session.user);
      }
      const [notices] = await this.getPool().execute("SELECT body FROM platform_notifications WHERE appointment_id=? AND user_id=? ORDER BY id DESC LIMIT 5", [id, req.session.user.id]);
      return res.render("booking-payment", {
        user: req.session.user,
        payment,
        notices,
        platformToken: formToken(req),
        mode: this.payments.mode
      });
    } catch (error) {
      return res.status(error.status || 503).send(error.status ? error.message : "Payment status is temporarily unavailable. Try again shortly.");
    }
  }


  /** POST /appointments/:id/payment. */
  async postAppointmentsByIdPayment(req, res) {
    try {
      const id = positiveInteger(req.params.id);
      if (!id) return res.sendStatus(404);
      return res.redirect(303, await this.payments.checkout(id, req.session.user));
    } catch (error) {
      return res.status(error.status || 503).send(error.status ? error.message : "Unable to start Stripe checkout. Try again shortly.");
    }
  }
}

module.exports = {
  PaymentController,
  webhookHandler
};
