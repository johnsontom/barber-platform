"use strict";

/** @file HTTP handlers and route registration for login. */
const bcrypt = require("bcrypt");
const UserRepository = require("../repositories/user-repository");
const {
  ADMIN_LOGIN_PATH,
  loginPathForUser
} = require("../middleware/session-access");
const {
  emailVerificationEnabled
} = require("../services/users/email-verification-service");
class LoginController {
  /** Store the portal settings and account repository used for authentication. */
  constructor({
    getPool,
    portal,
    secureCookies = false,
    verificationEnabled = emailVerificationEnabled()
  }) {
    this.getPool = getPool;
    this.users = new UserRepository({
      getPool
    });
    this.portal = portal;
    this.secureCookies = secureCookies;
    this.verificationEnabled = verificationEnabled;
  }

  /** Disable login caching and keep the administrator portal out of search indexes. */
  headers(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (this.portal.path === ADMIN_LOGIN_PATH) {
      res.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    }
    next();
  }

  /** Load this feature's form data and render its selections and validation feedback. */
  render(res, error = null, status = 200, success = null) {
    return res.status(status).render(this.portal.view, {
      title: this.portal.title,
      error,
      success,
      verificationEnabled: this.verificationEnabled
    });
  }

  /** Render the requested page and its current notices. */
  show(req, res) {
    if (req.session.user) return res.redirect("/dashboard");
    if (this.portal.path === "/login") {
      if (req.query.verification_disabled === "1" && !this.verificationEnabled) {
        return this.render(res, null, 200, "Email verification is currently disabled. Log in to access your account.");
      }
      if (req.query.email_verified === "1") {
        return this.render(res, null, 200, "Your email is verified. Log in to access your account.");
      }
      if (req.query.password_reset === "1") {
        return this.render(res, null, 200, "Your password has been changed. Log in with your new password.");
      }
    }
    const error = req.query.password_changed === "1" ? "Your password changed. Please log in again." : req.query.timeout === "1" ? "Your session expired. Please log in again." : null;
    return this.render(res, error);
  }

  /** Validate credentials, admit only the portal's saved roles, and regenerate the session. */
  async authenticate(req, res) {
    try {
      const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      const password = typeof req.body?.password === "string" ? req.body.password : "";
      if (!email || email.length > 190 || !password || Buffer.byteLength(password, "utf8") > 72) {
        return this.render(res, "Invalid email or password.", 401);
      }
      const user = await this.users.findByEmail(email);
      if (!user || !(await bcrypt.compare(password, user.password_hash)) || !user.canUsePortal(this.portal.roles)) {
        return this.render(res, "Invalid email or password.", 401);
      }
      req.session.regenerate(error => {
        if (error) {
          console.error("Session regeneration error:", error);
          return res.status(500).send("Unable to log you in.");
        }
        const pendingVerification = user.needsEmailVerification(this.verificationEnabled);
        if (pendingVerification) req.session.pendingVerification = {
          userId: user.id
        };else {
          req.session.user = user.toSession(this.verificationEnabled);
          req.session.lastActivityAt = Date.now();
        }
        req.session.save(saveError => {
          if (saveError) {
            console.error("Session save error:", saveError);
            return res.status(500).send("Unable to save your session.");
          }
          return pendingVerification ? res.redirect(303, "/verify-email") : res.redirect("/dashboard");
        });
      });
    } catch (error) {
      console.error("Login error:", error);
      return res.status(500).send("Unable to log in right now.");
    }
  }

  /** Destroy the session and return the user to the appropriate login or homepage. */
  logout(req, res, next) {
    const destination = req.session.user.role === "admin" ? loginPathForUser(req.session.user) : "/";
    req.session.destroy(error => {
      if (error) return next(error);
      res.clearCookie("barber.sid", {
        httpOnly: true,
        sameSite: "lax",
        secure: this.secureCookies
      });
      return res.redirect(destination);
    });
  }
}

module.exports = LoginController;
