"use strict";

const {
  quoteFee
} = require("./platform-fee-service");
const {
  errorCode
} = require("../../middleware/platform-security");
async function transaction(pool, action) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const result = await action(db);
    await db.commit();
    return result;
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}
function fail(message, status = 409) {
  return Object.assign(new Error(message), {
    status
  });
}
async function enqueue(db, key, kind, payload) {
  await db.execute("INSERT IGNORE INTO platform_jobs (job_key,kind,payload,run_after) VALUES (?,?,?,UTC_TIMESTAMP())", [key, kind, JSON.stringify(payload)]);
}
async function queueRefund(db, payment) {
  if (payment.status !== "paid") return null;
  await db.execute("INSERT IGNORE INTO booking_refunds (payment_id,refund_pence) VALUES (?,?)", [payment.id, payment.fee_pence]);
  const [[refund]] = await db.execute("SELECT * FROM booking_refunds WHERE payment_id = ?", [payment.id]);
  if (refund.status === "succeeded") return refund;
  await enqueue(db, `refund-${refund.id}`, "refund", {
    refundId: String(refund.id)
  });
  await enqueue(db, `refund-started-${refund.id}`, "notice", {
    appointmentId: payment.appointment_id,
    template: "refund_started"
  });
  return refund;
}


/** Booking Payment Service. Dependencies and shared workflow state belong to this instance. */
class BookingPaymentService {
  /** Store dependencies and initialise this service instance. */
  constructor({
    getPool,
    provider,
    env = process.env
  }) {
    this.getPool = getPool;
    this.provider = provider;
    this.env = env;
    this.fee = this.fee.bind(this);
    this.reserve = this.reserve.bind(this);
    this.details = this.details.bind(this);
    this.checkout = this.checkout.bind(this);
    this.processCheckout = this.processCheckout.bind(this);
    this.cancel = this.cancel.bind(this);
    this.handleWebhook = this.handleWebhook.bind(this);
    this.recordRefund = this.recordRefund.bind(this);
    this.runRefund = this.runRefund.bind(this);
    this.retryRefund = this.retryRefund.bind(this);
    this.expireHolds = this.expireHolds.bind(this);
    this.reconcile = this.reconcile.bind(this);
    this.base = new URL(this.env.APP_BASE_URL || "http://localhost:3000");
    if (!["http:", "https:"].includes(this.base.protocol) || this.base.username || this.base.password || this.base.search || this.base.hash || this.base.pathname !== "/" || this.provider.mode === "live" && this.base.protocol !== "https:") throw new Error("Invalid payment return origin");
    Object.assign(this, {
      ready: this.provider.ready,
      mode: this.provider.mode
    });
  }
  fee(db, type, price, travel = 0, lock = false) {
    return quoteFee(db, type, price, travel, lock);
  }
  async reserve(db, {
    appointmentId,
    customerId,
    bookingType,
    fee,
    reservedStart
  }) {
    if (!fee.feePence) return;
    if (!this.provider.ready) throw fail("Stripe checkout is not configured. Please try again later.", 503);
    const expiry = new Date(Date.now() + 35 * 60000);
    if (reservedStart <= expiry) throw fail("Choose a later appointment so there is at least 35 minutes to complete payment before departure.");
    await db.execute(`INSERT INTO booking_payments (appointment_id,customer_id,booking_type,fee_pence,settings_version,hold_expires_at)
        VALUES (?,?,?,?,?,?)`, [appointmentId, customerId, bookingType, fee.feePence, fee.version, expiry.toISOString().slice(0, 19).replace("T", " ")]);
  }
  async details(appointmentId, user) {
    const [[row]] = await this.getPool().execute(`SELECT p.*,DATE_FORMAT(p.hold_expires_at,'%Y-%m-%dT%H:%i:%sZ') AS hold_expires_at,a.status AS appointment_status,s.owner_id,
        q.service_price,q.travel_fee,r.id AS refund_id,r.status AS refund_status,r.failure_code AS refund_failure
        FROM booking_payments p JOIN appointments a ON a.id=p.appointment_id JOIN salons s ON s.id=a.salon_id
        JOIN appointment_quotes q ON q.appointment_id=a.id LEFT JOIN booking_refunds r ON r.payment_id=p.id
        WHERE p.appointment_id=?`, [appointmentId]);
    if (!row || !(user.role === "admin" || user.role === "customer" && Number(row.customer_id) === Number(user.id) || user.role === "barber" && Number(row.owner_id) === Number(user.id))) return null;
    return row;
  }
  async checkout(appointmentId, user) {
    const payment = await this.details(appointmentId, user);
    if (!payment || user.role !== "customer" || Number(payment.customer_id) !== Number(user.id)) throw fail("Booking payment not found.", 404);
    if (payment.status === "paid") return `${this.base.origin}/appointments/${appointmentId}/payment`;
    if (payment.appointment_status !== "awaiting_payment" || new Date(payment.hold_expires_at) <= new Date()) throw fail("The payment hold expired or this appointment was cancelled. Please book again.");
    let session;
    try {
      if (!payment.checkout_session_id && new Date(payment.hold_expires_at).getTime() - Date.now() < 30 * 60000) throw fail("The window for starting payment has ended. Cancel this unpaid request and book again.");
      session = payment.checkout_session_id ? await this.provider.checkout(payment.checkout_session_id) : await this.provider.createCheckout(payment, this.base.origin);
      if (session.status === "complete") {
        await this.processCheckout(session);
        return `${this.base.origin}/appointments/${appointmentId}/payment`;
      }
      if (session.status !== "open" || !session.url || new URL(session.url).hostname !== "checkout.stripe.com") throw fail("This checkout is no longer available. Please book again.");
      await this.getPool().execute("UPDATE booking_payments SET checkout_session_id=?,status=IF(status IN ('paid','expired'),status,'pending'),failure_code=NULL WHERE id=? AND (checkout_session_id IS NULL OR checkout_session_id=?)", [session.id, payment.id, session.id]);
      return session.url;
    } catch (error) {
      await this.getPool().execute("UPDATE booking_payments SET failure_code=? WHERE id=? AND status!='paid'", [errorCode(error), payment.id]);
      throw error;
    }
  }
  async processCheckout(session, db = null) {
    const apply = async connection => {
      const paymentId = session.metadata?.payment_id;
      if (!/^\d+$/.test(String(paymentId || ""))) return;
      const [[reference]] = await connection.execute("SELECT appointment_id FROM booking_payments WHERE id=?", [paymentId]);
      if (!reference) return;
      const [[appointment]] = await connection.execute("SELECT status FROM appointments WHERE id=? FOR UPDATE", [reference.appointment_id]);
      const [[payment]] = await connection.execute("SELECT *,DATE_FORMAT(hold_expires_at,'%Y-%m-%dT%H:%i:%sZ') AS hold_expires_at FROM booking_payments WHERE id=? FOR UPDATE", [paymentId]);
      if (!payment) return;
      payment.appointment_status = appointment.status;
      if (payment.checkout_session_id && payment.checkout_session_id !== session.id || Number(session.client_reference_id) !== Number(payment.appointment_id) || Number(session.metadata.appointment_id) !== Number(payment.appointment_id) || Number(session.metadata.customer_id) !== Number(payment.customer_id) || Number(session.amount_total) !== Number(payment.fee_pence) || session.currency !== payment.currency || Boolean(session.livemode) !== (this.provider.mode === "live")) throw fail("Payment verification failed.");
      const intent = session.payment_intent;
      if (session.payment_status !== "paid" || typeof intent !== "object" || intent.status !== "succeeded" || Number(intent.amount_received) !== Number(payment.fee_pence) || intent.currency !== payment.currency || String(intent.metadata?.payment_id) !== String(payment.id) || Boolean(intent.livemode) !== (this.provider.mode === "live")) return;
      if (payment.status === "paid") return;
      await connection.execute("UPDATE booking_payments SET status='paid',paid_at=NOW(),payment_intent_id=?,checkout_session_id=?,failure_code=NULL WHERE id=?", [intent.id, session.id, payment.id]);
      payment.status = "paid";
      payment.payment_intent_id = intent.id;
      if (payment.appointment_status === "awaiting_payment" && new Date(payment.hold_expires_at) > new Date()) {
        await connection.execute("UPDATE appointments SET status='pending' WHERE id=? AND status='awaiting_payment'", [payment.appointment_id]);
        await enqueue(connection, `payment-paid-${payment.id}`, "notice", {
          appointmentId: payment.appointment_id,
          template: "payment_paid"
        });
      } else {
        // A late success after cancellation/expiry must never resurrect a slot.
        await connection.execute("UPDATE appointments SET status='cancelled' WHERE id=? AND status='awaiting_payment'", [payment.appointment_id]);
        if (payment.appointment_status !== "completed") await queueRefund(connection, payment);
      }
    };
    return db ? apply(db) : transaction(this.getPool(), apply);
  }
  async cancel(appointmentId, actor) {
    return transaction(this.getPool(), async db => {
      const [[booking]] = await db.execute("SELECT a.*,s.owner_id FROM appointments a JOIN salons s ON s.id=a.salon_id WHERE a.id=? FOR UPDATE", [appointmentId]);
      if (!booking || !(actor.role === "admin" || actor.role === "customer" && Number(booking.customer_id) === Number(actor.id) || actor.role === "barber" && Number(booking.owner_id) === Number(actor.id))) throw fail("Appointment not found.", 404);
      if (booking.status === "completed") throw fail("Completed appointments cannot be cancelled or refunded.");
      if (actor.role === "customer" && booking.status !== "cancelled" && new Date(booking.appointment_at) <= new Date()) throw fail("This appointment has already started.");
      if (!["pending", "confirmed", "awaiting_payment", "cancelled"].includes(booking.status)) throw fail("This appointment cannot be cancelled.");
      await db.execute("UPDATE appointments SET status='cancelled' WHERE id=?", [appointmentId]);
      const [[payment]] = await db.execute("SELECT * FROM booking_payments WHERE appointment_id=? FOR UPDATE", [appointmentId]);
      const refund = payment ? await queueRefund(db, payment) : null;
      return {
        refund
      };
    });
  }
  async handleWebhook(event) {
    const checkoutTypes = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired"];
    const session = checkoutTypes.includes(event.type) ? await this.provider.checkout(event.data.object.id) : null;
    const refundEvent = ["refund.created", "refund.updated", "refund.failed"].includes(event.type);
    const refund = refundEvent ? await this.provider.retrieveRefund(event.data.object.id) : null;
    await transaction(this.getPool(), async db => {
      const [inserted] = await db.execute("INSERT IGNORE INTO payment_webhook_events (provider_event_id,event_type) VALUES (?,?)", [event.id, event.type]);
      if (!inserted.affectedRows) return;
      if (session?.payment_status === "paid") await this.processCheckout(session, db);else if (session?.status === "expired") {
        const [[ref]] = await db.execute("SELECT appointment_id FROM booking_payments WHERE checkout_session_id=?", [session.id]);
        if (ref) await db.execute("SELECT id FROM appointments WHERE id=? FOR UPDATE", [ref.appointment_id]);
        const [[p]] = await db.execute("SELECT * FROM booking_payments WHERE checkout_session_id=? FOR UPDATE", [session.id]);
        if (p && p.status !== "paid") {
          await db.execute("UPDATE booking_payments SET status='expired' WHERE id=?", [p.id]);
          await db.execute("UPDATE appointments SET status='cancelled' WHERE id=? AND status='awaiting_payment'", [p.appointment_id]);
        }
      }
      if (refund) await this.recordRefund(db, refund);
      if (event.type === "payment_intent.payment_failed") {
        const intent = event.data.object;
        await db.execute("UPDATE booking_payments SET status='failed',failure_code='PAYMENT_FAILED',payment_intent_id=? WHERE id=? AND fee_pence=? AND currency=? AND status NOT IN ('paid','expired')", [intent.id, intent.metadata?.payment_id || 0, intent.amount, intent.currency]);
      }
    });
  }
  async recordRefund(db, providerRefund) {
    const [[reference]] = await db.execute(`SELECT p.appointment_id,p.payment_intent_id FROM booking_refunds r
        JOIN booking_payments p ON p.id=r.payment_id WHERE r.id=?`, [providerRefund.metadata?.booking_refund_id || 0]);
    const [[row]] = await db.execute("SELECT * FROM booking_refunds WHERE id=? FOR UPDATE", [providerRefund.metadata?.booking_refund_id || 0]);
    if (!row) return;
    Object.assign(row, reference);
    if (providerRefund.payment_intent !== row.payment_intent_id || Number(providerRefund.amount) !== Number(row.refund_pence) || providerRefund.currency !== "gbp") throw fail("Refund verification failed.");
    const state = providerRefund.status === "succeeded" ? "succeeded" : ["failed", "canceled"].includes(providerRefund.status) ? "failed" : "pending";
    const attempt = Number(providerRefund.metadata.attempt_number || 1);
    if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > Number(row.attempt_number)) throw fail("Invalid refund attempt.");
    await db.execute(`INSERT INTO booking_refund_attempts (refund_id,attempt_number,provider_refund_id,status,failure_code) VALUES (?,?,?,?,?)
        ON DUPLICATE KEY UPDATE provider_refund_id=VALUES(provider_refund_id),status=VALUES(status),failure_code=VALUES(failure_code)`, [row.id, attempt, providerRefund.id, state, state === "failed" ? "PROVIDER_REFUND_FAILED" : null]);
    if (row.status === "succeeded" || attempt !== Number(row.attempt_number) && state !== "succeeded") return;
    await db.execute("UPDATE booking_refunds SET status=?,provider_refund_id=?,failure_code=?,refunded_at=IF(?='succeeded',NOW(),refunded_at) WHERE id=?", [state, providerRefund.id, state === "failed" ? "PROVIDER_REFUND_FAILED" : null, state, row.id]);
    if (state !== "pending") await enqueue(db, `refund-${state}-${row.id}`, "notice", {
      appointmentId: row.appointment_id,
      template: `refund_${state}`
    });
  }
  async runRefund(refundId) {
    const [[row]] = await this.getPool().execute(`SELECT r.*,p.appointment_id,p.payment_intent_id,p.fee_pence,p.status AS payment_status,a.status AS appointment_status
        FROM booking_refunds r JOIN booking_payments p ON p.id=r.payment_id JOIN appointments a ON a.id=p.appointment_id WHERE r.id=?`, [refundId]);
    if (!row || row.status === "succeeded" || row.status === "failed" && row.provider_refund_id) return;
    if (row.appointment_status !== "cancelled" || row.payment_status !== "paid") throw fail("Refund requires a cancelled, paid booking.");
    try {
      const result = row.provider_refund_id ? await this.provider.retrieveRefund(row.provider_refund_id) : await this.provider.refund(row, row);
      await transaction(this.getPool(), db => this.recordRefund(db, result));
    } catch (error) {
      await this.getPool().execute("UPDATE booking_refunds SET failure_code=? WHERE id=? AND status!='succeeded'", [errorCode(error), refundId]);
      throw error;
    }
  }
  async retryRefund(refundId) {
    const [[current]] = await this.getPool().execute("SELECT * FROM booking_refunds WHERE id=?", [refundId]);
    if (!current || current.status !== "failed") throw fail("Only failed refunds can be retried.");
    let terminal = false;
    if (current.provider_refund_id) {
      const latest = await this.provider.retrieveRefund(current.provider_refund_id);
      await transaction(this.getPool(), db => this.recordRefund(db, latest));
      if (latest.status === "succeeded" || latest.status === "pending") return;
      terminal = ["failed", "canceled"].includes(latest.status);
    }
    await transaction(this.getPool(), async db => {
      const [[row]] = await db.execute("SELECT * FROM booking_refunds WHERE id=? FOR UPDATE", [refundId]);
      if (row.status !== "failed") return;
      await db.execute("UPDATE booking_refunds SET status='pending',failure_code=NULL,attempt_number=attempt_number+?,provider_refund_id=IF(?,NULL,provider_refund_id) WHERE id=?", [terminal ? 1 : 0, terminal ? 1 : 0, refundId]);
      await db.execute("UPDATE platform_jobs SET status='pending',attempts=0,run_after=UTC_TIMESTAMP(),lease_token=NULL,lease_until=NULL WHERE job_key=?", [`refund-${refundId}`]);
    });
  }
  async expireHolds() {
    const [expired] = await this.getPool().execute(`SELECT p.id,p.appointment_id FROM booking_payments p
        JOIN appointments a ON a.id=p.appointment_id WHERE a.status='awaiting_payment' AND p.status!='paid' AND p.hold_expires_at<=UTC_TIMESTAMP() LIMIT 100`);
    for (const reference of expired) await transaction(this.getPool(), async db => {
      const [[a]] = await db.execute("SELECT status FROM appointments WHERE id=? FOR UPDATE", [reference.appointment_id]);
      const [[p]] = await db.execute("SELECT status FROM booking_payments WHERE id=? AND hold_expires_at<=UTC_TIMESTAMP() FOR UPDATE", [reference.id]);
      if (a?.status !== "awaiting_payment" || !p || p.status === "paid") return;
      await db.execute("UPDATE appointments SET status='cancelled' WHERE id=?", [reference.appointment_id]);
      await db.execute("UPDATE booking_payments SET status='expired' WHERE id=?", [reference.id]);
    });
  }
  async reconcile() {
    if (!this.provider.ready) return;
    const [payments] = await this.getPool().execute(`SELECT checkout_session_id FROM booking_payments
        WHERE checkout_session_id IS NOT NULL AND status!='paid' AND hold_expires_at>DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 DAY) ORDER BY updated_at LIMIT 20`);
    for (const p of payments) {
      await this.processCheckout(await this.provider.checkout(p.checkout_session_id));
      await this.getPool().execute("UPDATE booking_payments SET updated_at=NOW() WHERE checkout_session_id=?", [p.checkout_session_id]);
    }
    const [refunds] = await this.getPool().execute("SELECT provider_refund_id FROM booking_refunds WHERE status='pending' AND provider_refund_id IS NOT NULL ORDER BY updated_at LIMIT 20");
    for (const r of refunds) {
      const result = await this.provider.retrieveRefund(r.provider_refund_id);
      await transaction(this.getPool(), db => this.recordRefund(db, result));
    }
  }
}


/** Compatibility factory; new code may construct BookingPaymentService directly. */
function createBookingPayments(...args) {
  return new BookingPaymentService(...args);
}

module.exports = {
  createBookingPayments,
  transaction,
  enqueue,
  queueRefund,
  BookingPaymentService
};
