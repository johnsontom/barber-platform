"use strict";

/** @file HTTP handlers and route registration for platform admin. */
const express = require("express");
const {
  formToken,
  csrf,
  writeLimit,
  audit,
  errorCode
} = require("../middleware/platform-security");
const {
  transaction
} = require("../services/payments/booking-payment-service");
const {
  positiveInteger
} = require("../services/bookings/appointment-service");
const fail = (message, status = 400) => Object.assign(new Error(message), {
  status
});
const reasonOf = req => {
  const reason = typeof req.body.reason === "string" ? req.body.reason.trim() : "";
  if (reason.length < 5 || reason.length > 1000) throw fail("Give a reason of 5–1,000 characters.");
  return reason;
};
/** PlatformAdmin HTTP controller. Request data stays local to each handler. */
class PlatformAdminController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    payments,
    moderation,
    requireAdmin
  }) {
    this.getPool = getPool;
    this.payments = payments;
    this.moderation = moderation;
    this.requireAdmin = requireAdmin;
    this.view = this.view.bind(this);
    this.run = this.run.bind(this);
    this.useMiddleware = this.useMiddleware.bind(this);
    this.getPayments = this.getPayments.bind(this);
    this.postPaymentsSettings = this.postPaymentsSettings.bind(this);
    this.postPaymentsRefundsByIdRetry = this.postPaymentsRefundsByIdRetry.bind(this);
    this.postPaymentsAppointmentsByIdCancel = this.postPaymentsAppointmentsByIdCancel.bind(this);
    this.getChatguard = this.getChatguard.bind(this);
    this.getChatguardById = this.getChatguardById.bind(this);
    this.postChatguardByIdAction = this.postChatguardByIdAction.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use(["/payments", "/chatguard"], this.requireAdmin, this.useMiddleware);
    this.router.get("/payments", this.run(this.getPayments));
    this.router.post("/payments/settings", writeLimit(), csrf, this.run(this.postPaymentsSettings));
    this.router.post("/payments/refunds/:id/retry", writeLimit(), csrf, this.run(this.postPaymentsRefundsByIdRetry));
    this.router.post("/payments/appointments/:id/cancel", writeLimit(), csrf, this.run(this.postPaymentsAppointmentsByIdCancel));
    this.router.get("/chatguard", this.run(this.getChatguard));
    this.router.get("/chatguard/:id", this.run(this.getChatguardById));
    this.router.post("/chatguard/:id/action", writeLimit(), csrf, this.run(this.postChatguardByIdAction));
  }


  /** Render an administrator view with shared platform navigation and form tokens. */
  view(req, res, name, data) {
    return res.render(name, {
      user: req.session.user,
      platformToken: formToken(req),
      ...data
    });
  }


  /** Run a protected administrator action and return clear validation feedback. */
  run(action) {
    return async (req, res, next) => {
      try {
        await action(req, res);
      } catch (error) {
        if (error.status) return res.status(error.status).send(error.message);
        console.error("Platform administration failed:", {
          code: errorCode(error)
        });
        res.status(503).send("Unable to complete this action. Please try again.");
      }
    };
  }


  /** USE middleware. */
  useMiddleware(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }


  /** GET /payments. */
  async getPayments(req, res) {
    const db = this.getPool(),
      page = Math.min(100000, positiveInteger(req.query.page) || 1),
      offset = (page - 1) * 50;
    const [settings] = await db.execute("SELECT * FROM platform_fee_settings ORDER BY booking_type");
    const [[summary]] = await db.execute(`SELECT COALESCE(SUM(IF(p.status='paid',p.fee_pence,0)),0) AS collected,
      COALESCE(SUM(IF(r.status='succeeded',r.refund_pence,0)),0) AS refunded,
      COALESCE(SUM(IF(r.status='pending',r.refund_pence,0)),0) AS pending,
      COALESCE(SUM(IF(r.status='failed',r.refund_pence,0)),0) AS failed FROM booking_payments p LEFT JOIN booking_refunds r ON r.payment_id=p.id`);
    const [rows] = await db.execute(`SELECT p.*,a.status AS appointment_status,u.full_name AS customer_name,s.name AS salon_name,r.id AS refund_id,r.status AS refund_status,r.provider_refund_id
      FROM booking_payments p JOIN appointments a ON a.id=p.appointment_id JOIN users u ON u.id=p.customer_id JOIN salons s ON s.id=a.salon_id LEFT JOIN booking_refunds r ON r.payment_id=p.id ORDER BY p.id DESC LIMIT 50 OFFSET ${offset}`);
    const [jobs] = await db.execute("SELECT id,kind,status,failure_code,attempts FROM platform_jobs WHERE status='failed' ORDER BY id DESC LIMIT 20");
    this.view(req, res, "admin-payments", {
      settings,
      summary,
      rows,
      jobs,
      page,
      ready: this.payments.ready,
      mode: this.payments.mode
    });
  }


  /** POST /payments/settings. */
  async postPaymentsSettings(req, res) {
    const type = req.body.booking_type,
      mode = req.body.fee_mode,
      enabled = req.body.enabled === "1";
    if (!["salon", "home"].includes(type) || !["fixed", "percentage"].includes(mode)) throw fail("Choose a valid visit type and fee mode.");
    if (!/^\d{1,4}(?:\.\d{1,2})?$/.test(req.body.fixed_fee || "") || !/^\d{1,3}(?:\.\d{1,2})?$/.test(req.body.percentage || "")) throw fail("Use valid fee and percentage amounts with up to two decimal places.");
    const fixed = Math.round(Number(req.body.fixed_fee) * 100),
      basis = Math.round(Number(req.body.percentage) * 100),
      version = positiveInteger(req.body.version);
    if (fixed > 100000 || basis > 10000 || !version || enabled && (mode === "fixed" && fixed < 30 || mode === "percentage" && basis === 0)) throw fail("Choose a fixed fee from £0.30–£1,000, or a percentage above 0 and at most 100%.");
    if (enabled && !this.payments.ready) throw fail("Configure Stripe test credentials and the signed webhook before enabling fees.", 409);
    await transaction(this.getPool(), async db => {
      const [result] = await db.execute("UPDATE platform_fee_settings SET enabled=?,fee_mode=?,fixed_pence=?,percentage_basis_points=?,version=version+1,updated_by=? WHERE booking_type=? AND version=?", [enabled ? 1 : 0, mode, fixed, basis, req.session.user.id, type, version]);
      if (!result.affectedRows) throw fail("These settings changed. Reload and review them.", 409);
      await audit(db, req.session.user.id, "fee_settings_updated", "fee_settings", type, JSON.stringify({
        enabled,
        mode,
        fixed,
        basis
      }));
    });
    res.redirect(303, "/admin/payments");
  }


  /** POST /payments/refunds/:id/retry. */
  async postPaymentsRefundsByIdRetry(req, res) {
    const id = positiveInteger(req.params.id);
    if (!id) throw fail("Invalid refund.");
    const reason = reasonOf(req);
    await this.payments.retryRefund(id);
    await audit(this.getPool(), req.session.user.id, "refund_retry", "refund", id, reason);
    res.redirect(303, "/admin/payments");
  }


  /** POST /payments/appointments/:id/cancel. */
  async postPaymentsAppointmentsByIdCancel(req, res) {
    const id = positiveInteger(req.params.id);
    if (!id) throw fail("Invalid appointment.");
    const reason = reasonOf(req);
    await this.payments.cancel(id, req.session.user);
    await audit(this.getPool(), req.session.user.id, "appointment_cancelled", "appointment", id, reason);
    res.redirect(303, `/appointments/${id}/confirmation?cancelled=1`);
  }


  /** GET /chatguard. */
  async getChatguard(req, res) {
    const page = Math.min(100000, positiveInteger(req.query.page) || 1),
      offset = (page - 1) * 50;
    const [incidents] = await this.getPool().execute(`SELECT l.*,u.full_name,u.role,c.customer_id,s.owner_id,s.name AS salon_name,
      customer.full_name AS customer_name,owner.full_name AS owner_name,
      (SELECT COUNT(*) FROM chat_moderation_logs v WHERE v.user_id=l.user_id AND v.blocked=1 AND v.review_status!='dismissed' AND v.level IN ('block','review') AND v.created_at>DATE_SUB(NOW(),INTERVAL 90 DAY)) AS violation_count
      FROM chat_moderation_logs l JOIN users u ON u.id=l.user_id JOIN conversations c ON c.id=l.conversation_id JOIN salons s ON s.id=c.salon_id JOIN users customer ON customer.id=c.customer_id JOIN users owner ON owner.id=s.owner_id ORDER BY l.id DESC LIMIT 50 OFFSET ${offset}`);
    this.view(req, res, "admin-chatguard", {
      incidents,
      page
    });
  }


  /** GET /chatguard/:id. */
  async getChatguardById(req, res) {
    const id = positiveInteger(req.params.id);
    if (!id) throw fail("Incident not found.", 404);
    const [[incident]] = await this.getPool().execute(`SELECT l.*,u.full_name,u.role FROM chat_moderation_logs l JOIN users u ON u.id=l.user_id WHERE l.id=?`, [id]);
    if (!incident) throw fail("Incident not found.", 404);
    const [messages] = await this.getPool().execute(`SELECT m.body,m.created_at,u.full_name FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.conversation_id=? ORDER BY m.id DESC LIMIT 100`, [incident.conversation_id]);
    const [actions] = await this.getPool().execute("SELECT a.*,u.full_name AS admin_name FROM admin_audit_logs a JOIN users u ON u.id=a.actor_id WHERE (entity_type='incident' AND entity_id=?) OR (entity_type='user' AND entity_id=?) ORDER BY a.id DESC LIMIT 50", [String(id), String(incident.user_id)]);
    const [restrictions] = await this.getPool().execute("SELECT * FROM user_restrictions WHERE user_id=? AND revoked_at IS NULL AND expires_at>NOW()", [incident.user_id]);
    await audit(this.getPool(), req.session.user.id, "moderation_evidence_viewed", "incident", id);
    this.view(req, res, "admin-chatguard-incident", {
      incident,
      messages,
      actions,
      restrictions
    });
  }


  /** POST /chatguard/:id/action. */
  async postChatguardByIdAction(req, res) {
    const id = positiveInteger(req.params.id),
      action = req.body.action,
      reason = reasonOf(req);
    if (!id || !["review", "dismiss", "warn", "restrict", "restore", "suspend", "restore_account"].includes(action)) throw fail("Invalid action.");
    const hours = positiveInteger(req.body.hours);
    if (["restrict", "suspend"].includes(action) && (!hours || hours > 720)) throw fail("Choose a restriction duration from 1–720 hours.");
    await transaction(this.getPool(), async db => {
      const [[ref]] = await db.execute("SELECT user_id FROM chat_moderation_logs WHERE id=?", [id]);
      if (!ref) throw fail("Incident not found.", 404);
      const [[target]] = await db.execute("SELECT id,role FROM users WHERE id=? FOR UPDATE", [ref.user_id]);
      if (!target || !["customer", "barber"].includes(target.role)) throw fail("This account cannot be moderated here.");
      const [[incident]] = await db.execute("SELECT * FROM chat_moderation_logs WHERE id=? FOR UPDATE", [id]);
      if (action === "review" || action === "dismiss") await db.execute("UPDATE chat_moderation_logs SET review_status=? WHERE id=?", [action === "dismiss" ? "dismissed" : "reviewed", id]);
      if (action === "warn") await db.execute("INSERT INTO platform_notifications (notice_key,user_id,body) VALUES (?,?,?)", [`admin-warning-${id}-${require("crypto").randomUUID()}`, target.id, `An administrator issued a ChatGuard warning: ${reason}`]);
      if (["restrict", "suspend"].includes(action)) await db.execute("INSERT INTO user_restrictions (user_id,scope,reason,created_by,expires_at) VALUES (?,?,?,?,DATE_ADD(NOW(),INTERVAL ? HOUR))", [target.id, action === "suspend" ? "account" : "messaging", reason, req.session.user.id, hours]);
      if (["restore", "restore_account"].includes(action)) await db.execute("UPDATE user_restrictions SET revoked_at=NOW() WHERE user_id=? AND scope=? AND revoked_at IS NULL", [target.id, action === "restore_account" ? "account" : "messaging"]);
      await audit(db, req.session.user.id, `chatguard_${action}`, "incident", id, reason);
      if (["restrict", "restore", "suspend", "restore_account"].includes(action)) await audit(db, req.session.user.id, `chatguard_${action}`, "user", target.id, reason);
    });
    res.redirect(303, `/admin/chatguard/${id}`);
  }
}


/** ChatGuard HTTP controller. Request data stays local to each handler. */
class ChatGuardController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    moderation,
    requireLogin
  }) {
    this.getPool = getPool;
    this.moderation = moderation;
    this.requireLogin = requireLogin;
    this.getPrivacyChatguard = this.getPrivacyChatguard.bind(this);
    this.getChatguardAppeals = this.getChatguardAppeals.bind(this);
    this.postChatguardAppealsById = this.postChatguardAppealsById.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** GET /privacy/chatguard. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/privacy/chatguard", this.getPrivacyChatguard);
    this.router.get("/chatguard/appeals", this.requireLogin, this.getChatguardAppeals);
    this.router.post("/chatguard/appeals/:id", this.requireLogin, writeLimit(), csrf, this.postChatguardAppealsById);
  }
  getPrivacyChatguard(req, res) {
    return res.render("chatguard-privacy", {
      user: req.session?.user,
      evidenceDays: this.moderation.evidenceDays,
      metadataDays: this.moderation.metadataDays
    });
  }


  /** GET /chatguard/appeals. */
  async getChatguardAppeals(req, res) {
    try {
      const [incidents] = await this.getPool().execute("SELECT id,level,categories,blocked,review_status,appeal_text,created_at FROM chat_moderation_logs WHERE user_id=? ORDER BY id DESC LIMIT 100", [req.session.user.id]);
      const [restrictions] = await this.getPool().execute("SELECT scope,reason,expires_at FROM user_restrictions WHERE user_id=? AND revoked_at IS NULL AND expires_at>NOW()", [req.session.user.id]);
      const [notices] = await this.getPool().execute("SELECT body,appointment_id FROM platform_notifications WHERE user_id=? ORDER BY id DESC LIMIT 20", [req.session.user.id]);
      res.set("Cache-Control", "no-store");
      res.render("chatguard-appeals", {
        user: req.session.user,
        incidents,
        restrictions,
        notices,
        platformToken: formToken(req)
      });
    } catch {
      res.status(503).send("Moderation decisions are temporarily unavailable.");
    }
  }


  /** POST /chatguard/appeals/:id. */
  async postChatguardAppealsById(req, res) {
    const id = positiveInteger(req.params.id),
      text = typeof req.body.appeal === "string" ? req.body.appeal.trim() : "";
    if (!id || text.length < 5 || text.length > 1000) return res.status(400).send("Explain your challenge in 5–1,000 characters.");
    try {
      const [r] = await this.getPool().execute("UPDATE chat_moderation_logs SET appeal_text=?,appealed_at=NOW(),review_status='open' WHERE id=? AND user_id=?", [text, id, req.session.user.id]);
      if (!r.affectedRows) return res.sendStatus(404);
      res.redirect(303, "/chatguard/appeals");
    } catch {
      res.sendStatus(503);
    }
  }
}

module.exports = {
  PlatformAdminController,
  ChatGuardController
};
