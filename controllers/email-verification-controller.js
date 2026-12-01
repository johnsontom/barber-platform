"use strict";

/** @file HTTP handlers and route registration for email verification. */
const crypto = require("node:crypto");
const express = require("express");
const bcrypt = require("bcrypt");
const {
  rateLimit
} = require("express-rate-limit");
const {
  validToken,
  tokenHash,
  validatePassword
} = require("../services/users/password-reset-service");
const {
  createVerificationStore,
  emailVerificationEnabled
} = require("../services/users/email-verification-service");
const {
  createResetMailer
} = require("../services/email/mail-service");
/** EmailVerification HTTP controller. Request data stays local to each handler. */
class EmailVerificationController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    mailer = createResetMailer(),
    store = createVerificationStore({
      getPool
    }),
    secureCookies = false,
    verificationEnabled = emailVerificationEnabled()
  }) {
    this.getPool = getPool;
    this.mailer = mailer;
    this.store = store;
    this.secureCookies = secureCookies;
    this.verificationEnabled = verificationEnabled;
    this.limit = this.limit.bind(this);
    this.csrf = this.csrf.bind(this);
    this.csrfValid = this.csrfValid.bind(this);
    this.registration = this.registration.bind(this);
    this.verification = this.verification.bind(this);
    this.deliver = this.deliver.bind(this);
    this.useMiddleware = this.useMiddleware.bind(this);
    this.useVerifyEmail = this.useVerifyEmail.bind(this);
    this.getRegister = this.getRegister.bind(this);
    this.postRegister = this.postRegister.bind(this);
    this.getVerifyEmail = this.getVerifyEmail.bind(this);
    this.postVerifyEmailResend = this.postVerifyEmailResend.bind(this);
    this.getVerifyEmailConfirm = this.getVerifyEmailConfirm.bind(this);
    this.postVerifyEmailConfirm = this.postVerifyEmailConfirm.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use(["/register", "/verify-email"], this.useMiddleware);
    this.router.use("/verify-email", this.useVerifyEmail);
    this.router.get("/register", this.getRegister);
    this.router.post("/register", this.limit(5), this.postRegister);
    this.router.get("/verify-email", this.getVerifyEmail);
    this.router.post("/verify-email/resend", this.limit(5), this.postVerifyEmailResend);
    this.router.get("/verify-email/confirm", this.getVerifyEmailConfirm);
    this.router.post("/verify-email/confirm", this.limit(10), this.postVerifyEmailConfirm);
  }
  limit(attempts) {
    return rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: attempts,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      message: "Too many attempts. Please wait 15 minutes before trying again."
    });
  }


  /** Reject writes whose form token does not match the current session. */
  csrf(req) {
    if (!req.session.emailVerificationCsrf) req.session.emailVerificationCsrf = crypto.randomBytes(32).toString("hex");
    return req.session.emailVerificationCsrf;
  }


  /** Check the submitted token against the form token held in the session. */
  csrfValid(req) {
    const supplied = req.body?.csrf_token,
      expected = req.session.emailVerificationCsrf;
    return validToken(supplied) && validToken(expected) && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
  }


  /** Render registration with submitted values and verification settings. */
  registration(req, res, status = 200, error = null) {
    return res.status(status).render("register", {
      title: "Create Account | Barber Finder",
      error,
      csrfToken: this.csrf(req),
      verificationEnabled: this.verificationEnabled
    });
  }


  /** Render the verification page with pending-account state and notices. */
  verification(req, res, options = {}) {
    return res.status(options.status || 200).render("verify-email", {
      title: "Verify your email | Barber Finder",
      error: null,
      invalid: false,
      confirm: false,
      email: null,
      sent: false,
      pending: false,
      csrfToken: this.csrf(req),
      ...options
    });
  }


  /** Send verification mail and invalidate an unusable link when delivery fails. */
  async deliver(issued) {
    try {
      await this.mailer.sendEmailVerification(issued);
      return true;
    } catch (error) {
      console.error("Verification email delivery failed:", {
        code: error.code || "DELIVERY_FAILED"
      });
      await this.store.invalidate(issued.hash);
      return false;
    }
  }


  /** USE middleware. */
  useMiddleware(req, res, next) {
    res.set({
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow"
    });
    next();
  }


  /** USE /verify-email. */
  useVerifyEmail(req, res, next) {
    if (this.verificationEnabled) return next();
    delete req.session.emailVerificationHash;
    return res.redirect(303, req.session.user ? "/dashboard" : "/login?verification_disabled=1");
  }


  /** GET /register. */
  getRegister(req, res) {
    return req.session.user ? res.redirect("/dashboard") : this.registration(req, res);
  }


  /** POST /register. */
  async postRegister(req, res) {
    if (req.session.user) return res.redirect("/dashboard");
    if (!this.csrfValid(req)) return this.registration(req, res, 403, "Please reload this page and try again.");
    const fullName = typeof req.body?.full_name === "string" ? req.body.full_name.trim() : "";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = req.body?.password,
      role = req.body?.role || "customer";
    if (!fullName || fullName.length > 120 || email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || validatePassword(password, password) || !["customer", "barber"].includes(role)) {
      return this.registration(req, res, 400, "Check your details. Use a valid email and a password with at least 8 characters, up to 72 bytes.");
    }
    if (this.verificationEnabled && !this.mailer.available) return this.registration(req, res, 503, "Registration emails are temporarily unavailable. Please try again later.");
    try {
      const issued = await this.store.register({
        fullName,
        email,
        passwordHash: await bcrypt.hash(password, 12),
        role,
        verificationEnabled: this.verificationEnabled
      });
      await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
      if (this.verificationEnabled) {
        // Pending verification is not an authenticated session and grants no dashboard access.
        req.session.pendingVerification = {
          userId: issued.userId
        };
        const sent = await this.deliver(issued);
        req.session.verificationDeliveryFailed = !sent;
        req.session.verificationEmailSent = sent;
      } else {
        req.session.user = {
          id: issued.userId,
          fullName,
          email,
          role,
          approvalStatus: role === "barber" ? "pending" : "approved",
          passwordVersion: 0,
          emailVerificationRequired: false,
          emailVerified: false
        };
        req.session.lastActivityAt = Date.now();
      }
      await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
      return res.redirect(303, this.verificationEnabled ? "/verify-email" : "/dashboard");
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") return this.registration(req, res, 409, this.verificationEnabled ? "This email is already registered. Log in to verify your email or access your account." : "This email is already registered. Please log in.");
      console.error("Registration failed:", {
        code: error.code || "REGISTRATION_FAILED"
      });
      return this.registration(req, res, 503, "Unable to create your account right now. If your account was created, please log in.");
    }
  }


  /** GET /verify-email. */
  async getVerifyEmail(req, res) {
    try {
      if (req.query.token !== undefined) {
        delete req.session.emailVerificationHash;
        if (!validToken(req.query.token)) return this.verification(req, res, {
          status: 400,
          invalid: true
        });
        const hash = tokenHash(req.query.token);
        if (!(await this.store.usable(hash))) return this.verification(req, res, {
          status: 400,
          invalid: true
        });
        req.session.emailVerificationHash = hash;
        this.csrf(req);
        return req.session.save(error => error ? this.verification(req, res, {
          status: 503,
          error: "Unable to open this link. Please try again."
        }) : res.redirect(303, "/verify-email/confirm"));
      }
      if (req.session.user) return res.redirect("/dashboard");
      const user = await this.store.pending(req.session.pendingVerification?.userId);
      const failed = req.session.verificationDeliveryFailed;
      return this.verification(req, res, {
        pending: Boolean(user),
        email: user?.email,
        sent: Boolean(user) && req.session.verificationEmailSent === true,
        error: user && failed ? "We could not send your verification email. Please try resending it." : null
      });
    } catch (error) {
      console.error("Verification page failed:", {
        code: error.code
      });
      return this.verification(req, res, {
        status: 503,
        error: "Email verification is temporarily unavailable. Please try again later."
      });
    }
  }


  /** POST /verify-email/resend. */
  async postVerifyEmailResend(req, res) {
    if (!this.csrfValid(req)) return this.verification(req, res, {
      status: 403,
      error: "Please reload this page and try again."
    });
    try {
      // The account is taken only from a registration or password-authenticated pending session.
      const user = await this.store.pending(req.session.pendingVerification?.userId);
      if (!user) return res.redirect(303, "/login");
      if (!this.mailer.available) return this.verification(req, res, {
        status: 503,
        pending: true,
        email: user.email,
        error: "Verification emails are temporarily unavailable. Please try again later."
      });
      const issued = await this.store.issue(user.id);
      if (!issued) return this.verification(req, res, {
        status: 429,
        pending: true,
        email: user.email,
        error: "Please wait a minute before requesting another verification email."
      });
      const sent = await this.deliver(issued);
      req.session.verificationDeliveryFailed = !sent;
      req.session.verificationEmailSent = sent;
      return this.verification(req, res, {
        status: sent ? 200 : 503,
        pending: true,
        email: user.email,
        sent,
        error: sent ? null : "We could not send your verification email. Please try again."
      });
    } catch (error) {
      console.error("Verification resend failed:", {
        code: error.code
      });
      return this.verification(req, res, {
        status: 503,
        error: "Unable to resend verification right now. Please try again later."
      });
    }
  }


  /** GET /verify-email/confirm. */
  async getVerifyEmailConfirm(req, res) {
    try {
      const usable = await this.store.usable(req.session.emailVerificationHash);
      return this.verification(req, res, {
        status: usable ? 200 : 400,
        confirm: usable,
        invalid: !usable
      });
    } catch {
      return this.verification(req, res, {
        status: 503,
        error: "Unable to check this link right now. Please try again."
      });
    }
  }


  /** POST /verify-email/confirm. */
  async postVerifyEmailConfirm(req, res) {
    if (!this.csrfValid(req)) return this.verification(req, res, {
      status: 403,
      error: "Please reopen the verification link and try again."
    });
    try {
      if (!(await this.store.consume(req.session.emailVerificationHash))) return this.verification(req, res, {
        status: 400,
        invalid: true
      });
      req.session.destroy(error => {
        if (error) console.error("Verification session cleanup failed.");
        res.clearCookie("barber.sid", {
          httpOnly: true,
          sameSite: "lax",
          secure: this.secureCookies
        });
        return res.redirect(303, "/login?email_verified=1");
      });
    } catch (error) {
      console.error("Email verification failed:", {
        code: error.code
      });
      return this.verification(req, res, {
        status: 503,
        error: "Unable to verify your email right now. Please reopen your link and try again."
      });
    }
  }
}

module.exports = {
  EmailVerificationController
};
