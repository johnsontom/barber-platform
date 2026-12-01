"use strict";

/** @file HTTP handlers and route registration for password reset. */
const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcrypt");
const {
  setTimeout: delay
} = require("node:timers/promises");
const {
  rateLimit
} = require("express-rate-limit");
const {
  createResetStore,
  validToken,
  tokenHash,
  validatePassword
} = require("../services/users/password-reset-service");
const {
  createResetMailer
} = require("../services/email/mail-service");
/** PasswordReset HTTP controller. Request data stays local to each handler. */
class PasswordResetController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    mailer = createResetMailer(),
    secureCookies = false,
    store = createResetStore({
      getPool
    }),
    responseDelayMs = 500
  }) {
    this.getPool = getPool;
    this.mailer = mailer;
    this.secureCookies = secureCookies;
    this.store = store;
    this.responseDelayMs = responseDelayMs;
    this.privatePage = this.privatePage.bind(this);
    this.csrf = this.csrf.bind(this);
    this.csrfValid = this.csrfValid.bind(this);
    this.forgot = this.forgot.bind(this);
    this.reset = this.reset.bind(this);
    this.getForgotPassword = this.getForgotPassword.bind(this);
    this.postForgotPassword = this.postForgotPassword.bind(this);
    this.getResetPassword = this.getResetPassword.bind(this);
    this.postResetPassword = this.postResetPassword.bind(this);
    this.router = express.Router();
    this.requestLimit = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 5,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: "Too many reset requests. Please wait 15 minutes before trying again."
    });
    this.resetLimit = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: "Too many password reset attempts. Please wait 15 minutes before trying again."
    });
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/forgot-password", this.privatePage, this.getForgotPassword);
    this.router.post("/forgot-password", this.privatePage, this.requestLimit, this.postForgotPassword);
    this.router.get("/reset-password", this.privatePage, this.getResetPassword);
    this.router.post("/reset-password", this.privatePage, this.resetLimit, this.postResetPassword);
  }


  /** Disable response caching for account recovery pages. */
  privatePage(req, res, next) {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow"
    });
    next();
  }


  /** Reject writes whose form token does not match the current session. */
  csrf(req) {
    if (!req.session.passwordResetCsrf) req.session.passwordResetCsrf = crypto.randomBytes(32).toString("hex");
    return req.session.passwordResetCsrf;
  }


  /** Check the submitted token against the form token held in the session. */
  csrfValid(req) {
    const supplied = req.body?.csrf_token,
      expected = req.session.passwordResetCsrf;
    return validToken(supplied) && validToken(expected) && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
  }


  /** Render the password recovery form and a session-bound submission token. */
  forgot(req, res, {
    status = 200,
    error = null,
    sent = false
  } = {}) {
    return res.status(status).render("forgot-password", {
      title: "Forgot password | Barber Finder",
      error,
      sent,
      csrfToken: this.csrf(req)
    });
  }


  /** Render the new-password form for the selected reset link. */
  reset(req, res, {
    status = 200,
    error = null,
    invalid = false
  } = {}) {
    return res.status(status).render("reset-password", {
      title: "Reset password | Barber Finder",
      error,
      invalid,
      csrfToken: this.csrf(req)
    });
  }


  /** GET /forgot-password. */
  getForgotPassword(req, res) {
    return this.forgot(req, res);
  }


  /** POST /forgot-password. */
  async postForgotPassword(req, res) {
    if (!this.csrfValid(req)) return this.forgot(req, res, {
      status: 403,
      error: "Please reload this page and try again."
    });
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return this.forgot(req, res, {
        status: 400,
        error: "Enter the email address registered on your account."
      });
    }
    if (!this.mailer.available) return this.forgot(req, res, {
      status: 503,
      error: "Password-reset emails are temporarily unavailable. Please try again later."
    });
    try {
      const startedAt = Date.now();
      const issued = await this.store.issue(email);
      if (issued) {
        // Delivery happens independently of the response, so account existence
        // and SMTP timing do not change what the requester sees.
        this.mailer.sendPasswordReset(issued).catch(async error => {
          console.error("Password reset email delivery failed:", {
            code: error.code || "DELIVERY_FAILED"
          });
          try {
            await this.store.invalidate(issued.hash);
          } catch {
            console.error("Could not invalidate an undelivered password reset.");
          }
        });
      }
      await delay(Math.max(0, this.responseDelayMs - (Date.now() - startedAt)));
      return this.forgot(req, res, {
        sent: true
      });
    } catch (error) {
      console.error("Password reset request failed:", {
        code: error.code
      });
      return this.forgot(req, res, {
        status: 503,
        error: "Password reset is temporarily unavailable. Please try again later."
      });
    }
  }


  /** GET /reset-password. */
  async getResetPassword(req, res) {
    try {
      if (req.query.token !== undefined) {
        delete req.session.passwordResetHash;
        if (!validToken(req.query.token)) return this.reset(req, res, {
          status: 400,
          invalid: true
        });
        const hash = tokenHash(req.query.token);
        if (!(await this.store.usable(hash))) return this.reset(req, res, {
          status: 400,
          invalid: true
        });
        req.session.passwordResetHash = hash;
        this.csrf(req);
        return req.session.save(error => error ? res.status(503).send("Unable to open your reset link. Please try again.") : res.redirect(303, "/reset-password"));
      }
      if (!(await this.store.usable(req.session.passwordResetHash))) return this.reset(req, res, {
        status: 400,
        invalid: true
      });
      return this.reset(req, res);
    } catch (error) {
      console.error("Password reset link check failed:", {
        code: error.code
      });
      return this.reset(req, res, {
        status: 503,
        error: "Password reset is temporarily unavailable. Please try again later.",
        invalid: true
      });
    }
  }


  /** POST /reset-password. */
  async postResetPassword(req, res) {
    if (!this.csrfValid(req)) return this.reset(req, res, {
      status: 403,
      error: "Please reopen the link from your email and try again.",
      invalid: true
    });
    try {
      const hash = req.session.passwordResetHash;
      if (!(await this.store.usable(hash))) return this.reset(req, res, {
        status: 400,
        invalid: true
      });
      const error = validatePassword(req.body?.password, req.body?.password_confirmation);
      if (error) return this.reset(req, res, {
        status: 400,
        error
      });
      const passwordHash = await bcrypt.hash(req.body.password, 12);
      if (!(await this.store.consume(hash, passwordHash))) return this.reset(req, res, {
        status: 400,
        invalid: true
      });
      req.session.destroy(sessionError => {
        if (sessionError) console.error("Reset session cleanup failed.");
        res.clearCookie("barber.sid", {
          httpOnly: true,
          sameSite: "lax",
          secure: this.secureCookies
        });
        return res.redirect(303, "/login?password_reset=1");
      });
    } catch (error) {
      console.error("Password reset failed:", {
        code: error.code
      });
      return this.reset(req, res, {
        status: 503,
        error: "Unable to change your password right now. Please try again."
      });
    }
  }
}

module.exports = {
  PasswordResetController
};
