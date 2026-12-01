"use strict";

const crypto = require("node:crypto");
const User = require("../../models/users/user");
const {
  tokenHash,
  validToken,
  utcDateTime,
  REQUEST_COOLDOWN_MS
} = require("./password-reset-service");
const VERIFICATION_LIFETIME_MS = 24 * 60 * 60 * 1000;
function emailVerificationEnabled(env = process.env) {
  return String(env.EMAIL_VERIFICATION_ENABLED || "true").trim().toLowerCase() !== "false";
}
function needsEmailVerification(user, enabled = true) {
  return Boolean(user && User.fromRow(user).needsEmailVerification(enabled));
}


/** Email Verification Service. Dependencies and shared workflow state belong to this instance. */
class EmailVerificationService {
  /** Store dependencies and initialise this service instance. */
  constructor({
    getPool,
    now = () => new Date()
  }) {
    this.getPool = getPool;
    this.now = now;
    this.saveToken = this.saveToken.bind(this);
    this.transaction = this.transaction.bind(this);
    this.register = this.register.bind(this);
    this.pending = this.pending.bind(this);
    this.issue = this.issue.bind(this);
    this.usable = this.usable.bind(this);
    this.consume = this.consume.bind(this);
    this.invalidate = this.invalidate.bind(this);
  }


  /** Store the token hash and expiry; keep the original token only for its email link. */
  async saveToken(connection, user) {
    const issuedAt = this.now(),
      token = crypto.randomBytes(32).toString("hex"),
      hash = tokenHash(token);
    await connection.execute(`INSERT INTO email_verification_tokens (user_id, token_hash, issued_at, expires_at, used_at)
      VALUES (?, ?, ?, ?, NULL) ON DUPLICATE KEY UPDATE
      token_hash = VALUES(token_hash), issued_at = VALUES(issued_at), expires_at = VALUES(expires_at), used_at = NULL`, [user.id, hash, utcDateTime(issuedAt), utcDateTime(new Date(issuedAt.getTime() + VERIFICATION_LIFETIME_MS))]);
    return {
      userId: user.id,
      email: user.email,
      token,
      hash
    };
  }


  /** Commit all account changes together and release the connection on every outcome. */
  async transaction(work) {
    const connection = await this.getPool().getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }


  /** Create a customer or salon-owner account with its email-verification state. */
  async register({
    fullName,
    email,
    passwordHash,
    role,
    verificationEnabled = true
  }) {
    if (!["customer", "barber"].includes(role)) throw new Error("Invalid registration role");
    return this.transaction(async connection => {
      const [result] = await connection.execute(`INSERT INTO users
        (full_name, email, password_hash, role, approval_status, email_verification_required, email_verified_at)
        VALUES (?, ?, ?, ?, ?, 1, NULL)`, [fullName, email, passwordHash, role, role === "barber" ? "pending" : "approved"]);
      return verificationEnabled ? this.saveToken(connection, {
        id: result.insertId,
        email
      }) : {
        userId: result.insertId,
        email
      };
    });
  }


  /** Load the account awaiting email verification in the current session. */
  async pending(userId) {
    if (!Number.isSafeInteger(userId) || userId <= 0) return null;
    const [[user]] = await this.getPool().execute(`SELECT id, email, role, email_verification_required, email_verified_at
      FROM users WHERE id = ? LIMIT 1`, [userId]);
    return needsEmailVerification(user) ? user : null;
  }


  /** Issue a single-use account token while respecting cooldown and expiry rules. */
  async issue(userId) {
    return this.transaction(async connection => {
      const [[user]] = await connection.execute(`SELECT id, email, role, email_verification_required, email_verified_at
        FROM users WHERE id = ? FOR UPDATE`, [userId]);
      if (!needsEmailVerification(user)) return null;
      const [[recent]] = await connection.execute(`SELECT user_id FROM email_verification_tokens
        WHERE user_id = ? AND issued_at > ? FOR UPDATE`, [user.id, utcDateTime(new Date(this.now().getTime() - REQUEST_COOLDOWN_MS))]);
      return recent ? null : this.saveToken(connection, user);
    });
  }


  /** Check that an account token is current, unused, and eligible for this workflow. */
  async usable(hash) {
    if (!validToken(hash)) return false;
    const [[row]] = await this.getPool().execute(`SELECT v.user_id FROM email_verification_tokens v JOIN users u ON u.id = v.user_id
      WHERE v.token_hash = ? AND v.used_at IS NULL AND v.expires_at > ?
        AND u.role IN ('customer', 'barber') AND u.email_verification_required = 1 AND u.email_verified_at IS NULL LIMIT 1`, [hash, utcDateTime(this.now())]);
    return Boolean(row);
  }


  /** Use an account token transactionally so concurrent requests cannot reuse it. */
  async consume(hash) {
    if (!validToken(hash)) return false;
    return this.transaction(async connection => {
      const [[entry]] = await connection.execute("SELECT user_id FROM email_verification_tokens WHERE token_hash = ? LIMIT 1", [hash]);
      if (!entry) return false;
      // Match the issuance lock order and recheck everything under the locks.
      const [[user]] = await connection.execute(`SELECT id, role, email_verification_required, email_verified_at
        FROM users WHERE id = ? FOR UPDATE`, [entry.user_id]);
      if (!needsEmailVerification(user)) return false;
      const changedAt = utcDateTime(this.now());
      const [[row]] = await connection.execute(`SELECT user_id FROM email_verification_tokens
        WHERE user_id = ? AND token_hash = ? AND used_at IS NULL AND expires_at > ? FOR UPDATE`, [user.id, hash, changedAt]);
      if (!row) return false;
      await connection.execute("UPDATE users SET email_verified_at = ? WHERE id = ?", [changedAt, user.id]);
      await connection.execute("UPDATE email_verification_tokens SET used_at = ? WHERE user_id = ?", [changedAt, user.id]);
      return true;
    });
  }


  /** Invalidate a token whose email could not be delivered or whose flow ended. */
  async invalidate(hash) {
    await this.getPool().execute("DELETE FROM email_verification_tokens WHERE token_hash = ?", [hash]);
  }
}


/** Compatibility factory; new code may construct EmailVerificationService directly. */
function createVerificationStore(...args) {
  return new EmailVerificationService(...args);
}

module.exports = {
  VERIFICATION_LIFETIME_MS,
  emailVerificationEnabled,
  needsEmailVerification,
  createVerificationStore,
  EmailVerificationService
};
