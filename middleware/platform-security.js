"use strict";

/** @file Session form tokens, write throttling, safe error codes, and administrator audit records. */
const crypto = require("crypto");
const {
  rateLimit
} = require("express-rate-limit");
function formToken(req) {
  return req.session.platformToken ||= crypto.randomBytes(32).toString("hex");
}
function csrf(req, res, next) {
  if (typeof req.body?.platform_token !== "string" || req.body.platform_token !== req.session?.platformToken) return res.status(403).send("This form expired. Reload the page and try again.");
  next();
}
const writeLimit = () => rateLimit({
  windowMs: 60000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: "Too many requests. Please try again shortly."
});
function errorCode(error) {
  return String(error?.code || "UNAVAILABLE").replace(/[^A-Za-z0-9_]/g, "").slice(0, 80);
}
async function audit(db, actorId, action, entityType, entityId, reason = null) {
  await db.execute("INSERT INTO admin_audit_logs (actor_id,action,entity_type,entity_id,reason) VALUES (?,?,?,?,?)", [actorId, action, entityType, String(entityId), reason]);
}

module.exports = {
  formToken,
  csrf,
  writeLimit,
  audit,
  errorCode
};
