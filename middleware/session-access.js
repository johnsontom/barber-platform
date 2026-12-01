"use strict";

/** @file Login, administrator, idle-expiry, password-version, and verification gates. */
const ADMIN_LOGIN_PATH = "/admin/login";
const {
  needsEmailVerification,
  emailVerificationEnabled
} = require("../services/users/email-verification-service");
function loginPathForUser(user) {
  return user?.role === "admin" ? ADMIN_LOGIN_PATH : "/login";
}
function requireLogin(req, res, next) {
  if (!req.session?.user) return res.redirect("/login");
  if (["customer", "barber"].includes(req.session.user.role) && req.session.user.emailVerificationRequired && !req.session.user.emailVerified) return res.redirect("/verify-email");
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session?.user) return res.redirect(ADMIN_LOGIN_PATH);
  if (req.session.user.role !== "admin") {
    return res.status(403).send("Platform administrator access required.");
  }
  next();
}
function createSessionActivityMiddleware({
  idleTimeoutMs,
  secureCookies = false
}) {
  return (req, res, next) => {
    if (!req.session?.user) return next();
    const now = Date.now();
    const lastActivity = req.session.lastActivityAt;
    if (lastActivity && now - lastActivity > idleTimeoutMs) {
      // Capture the role before destroying the session.
      const loginPath = loginPathForUser(req.session.user);
      return req.session.destroy(error => {
        if (error) {
          console.error("Session expiry error:", error);
          return res.status(500).send("Could not expire session.");
        }
        res.clearCookie("barber.sid", {
          httpOnly: true,
          sameSite: "lax",
          secure: secureCookies
        });
        return res.redirect(`${loginPath}?timeout=1`);
      });
    }
    const path = String(req.originalUrl || req.url || "").split("?")[0];
    const background = path === "/api/live-notifications" || /^\/messages\/\d+\/feed$/.test(path) || req.headers?.["x-live-refresh"] === "1";
    if (!background) req.session.lastActivityAt = now;
    next();
  };
}
function createPasswordVersionMiddleware({
  getPool,
  secureCookies = false,
  verificationEnabled = emailVerificationEnabled()
}) {
  return async (req, res, next) => {
    const user = req.session?.user;
    if (!user) return next();
    try {
      const [[current]] = await getPool().execute(`SELECT password_version, role, email_verification_required, email_verified_at
        FROM users WHERE id = ? LIMIT 1`, [user.id]);
      if (current && current.role === user.role && Number(current.password_version) === Number(user.passwordVersion || 0)) {
        if (needsEmailVerification(current, verificationEnabled)) {
          return req.session.regenerate(error => {
            if (error) return res.status(503).send("Unable to refresh your session. Please try again.");
            req.session.pendingVerification = {
              userId: user.id
            };
            req.session.save(saveError => saveError ? res.status(503).send("Unable to save your session. Please try again.") : res.redirect(303, "/verify-email"));
          });
        }
        user.emailVerificationRequired = verificationEnabled && Number(current.email_verification_required) === 1;
        user.emailVerified = Boolean(current.email_verified_at);
        return next();
      }
      const loginPath = loginPathForUser(user);
      return req.session.destroy(error => {
        if (error) return res.status(503).send("Unable to refresh your session. Please try again.");
        res.clearCookie("barber.sid", {
          httpOnly: true,
          sameSite: "lax",
          secure: secureCookies
        });
        return res.redirect(`${loginPath}?password_changed=1`);
      });
    } catch (error) {
      console.error("Session password check failed:", {
        code: error.code
      });
      return res.status(503).send("Unable to verify your session right now. Please try again.");
    }
  };
}

module.exports = {
  ADMIN_LOGIN_PATH,
  loginPathForUser,
  requireLogin,
  requireAdmin,
  createSessionActivityMiddleware,
  createPasswordVersionMiddleware
};
