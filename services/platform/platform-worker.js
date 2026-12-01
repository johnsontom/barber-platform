"use strict";

const crypto = require("crypto");
const {
  transaction
} = require("../payments/booking-payment-service");
const {
  errorCode
} = require("../../middleware/platform-security");
const NOTICES = {
  payment_paid: "Your Barber Finder booking fee was paid. Your appointment request is waiting for salon confirmation. Service and travel are paid to the salon separately.",
  refund_started: "Your appointment was cancelled and a refund of your Barber Finder booking fee has been initiated. Bank processing takes additional time.",
  refund_succeeded: "Stripe has processed your Barber Finder booking fee refund. Your bank may take several working days to show the money in your account.",
  refund_failed: "Your Barber Finder booking fee refund needs attention. An administrator can retry it. You can check the latest status in appointment details."
};
/** Platform Worker. Dependencies and shared workflow state belong to this instance. */
class PlatformWorker {
  /** Store dependencies and initialise this service instance. */
  constructor({
    getPool,
    payments,
    mailer,
    moderation
  }) {
    this.getPool = getPool;
    this.payments = payments;
    this.mailer = mailer;
    this.moderation = moderation;
    this.start = this.start.bind(this);
    this.claim = this.claim.bind(this);
    this.notice = this.notice.bind(this);
    this.tick = this.tick.bind(this);
    this.busy = false;
  }
  start() {
    const timer = setInterval(this.tick, 60000);
    timer.unref();
    void this.tick();
    return () => clearInterval(timer);
  }


  /** Lease ready background jobs so only one worker can process each attempt. */
  async claim() {
    return transaction(this.getPool(), async db => {
      const [[job]] = await db.execute(`SELECT * FROM platform_jobs WHERE
        (status='pending' AND run_after<=UTC_TIMESTAMP()) OR (status='running' AND lease_until<UTC_TIMESTAMP())
        ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!job) return null;
      job.lease_token = crypto.randomBytes(32).toString("hex");
      await db.execute("UPDATE platform_jobs SET status='running',attempts=attempts+1,lease_token=?,lease_until=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 5 MINUTE) WHERE id=?", [job.lease_token, job.id]);
      job.attempts++;
      return job;
    });
  }


  /** Send a saved booking or refund notice to the intended account. */
  async notice(job, payload) {
    const [[customer]] = await this.getPool().execute("SELECT a.customer_id,u.email FROM appointments a JOIN users u ON u.id=a.customer_id WHERE a.id=?", [payload.appointmentId]);
    if (!customer || !NOTICES[payload.template]) throw new Error("Invalid notification");
    await this.getPool().execute("INSERT IGNORE INTO platform_notifications (notice_key,user_id,appointment_id,body) VALUES (?,?,?,?)", [job.job_key, customer.customer_id, payload.appointmentId, NOTICES[payload.template]]);
    if (this.mailer?.available) await this.mailer.sendBookingNotice({
      email: customer.email,
      appointmentId: payload.appointmentId,
      body: NOTICES[payload.template],
      noticeKey: job.job_key
    });
  }


  /** Process leased jobs, retries, reconciliation, and moderation retention cleanup. */
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      await this.payments.expireHolds();
      if (this.moderation) await this.moderation.cleanup();
      for (let i = 0; i < 10; i++) {
        const job = await this.claim();
        if (!job) break;
        try {
          const payload = typeof job.payload === "string" ? JSON.parse(job.payload) : job.payload;
          if (job.kind === "refund") await this.payments.runRefund(payload.refundId);else await this.notice(job, payload);
          await this.getPool().execute("UPDATE platform_jobs SET status='done',lease_token=NULL,lease_until=NULL,failure_code=NULL WHERE id=? AND lease_token=?", [job.id, job.lease_token]);
        } catch (error) {
          const final = job.attempts >= 8;
          await transaction(this.getPool(), async db => {
            const payload = typeof job.payload === "string" ? JSON.parse(job.payload) : job.payload;
            if (job.kind === "refund") await db.execute("SELECT id FROM booking_refunds WHERE id=? FOR UPDATE", [payload.refundId]);
            const [result] = await db.execute(`UPDATE platform_jobs SET status=?,failure_code=?,run_after=DATE_ADD(UTC_TIMESTAMP(),INTERVAL ? SECOND),lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=?`, [final ? "failed" : "pending", errorCode(error), Math.min(3600, 30 * 2 ** job.attempts), job.id, job.lease_token]);
            if (final && result.affectedRows && job.kind === "refund") {
              await db.execute("UPDATE booking_refunds SET status='failed',failure_code=? WHERE id=? AND status!='succeeded'", [errorCode(error), payload.refundId]);
              const [[r]] = await db.execute("SELECT p.appointment_id FROM booking_refunds r JOIN booking_payments p ON p.id=r.payment_id WHERE r.id=?", [payload.refundId]);
              if (r) await db.execute("INSERT IGNORE INTO platform_jobs (job_key,kind,payload,run_after) VALUES (?,'notice',?,UTC_TIMESTAMP())", [`refund-failed-${payload.refundId}`, JSON.stringify({
                appointmentId: r.appointment_id,
                template: "refund_failed"
              })]);
            }
          });
        }
      }
      await this.payments.reconcile();
    } catch (error) {
      console.error("Platform worker unavailable:", {
        code: errorCode(error)
      });
    } finally {
      this.busy = false;
    }
  }
}


/** Compatibility factory; new code may construct PlatformWorker directly. */
function createPlatformWorker(...args) {
  return new PlatformWorker(...args);
}

module.exports = {
  createPlatformWorker,
  NOTICES,
  PlatformWorker
};
