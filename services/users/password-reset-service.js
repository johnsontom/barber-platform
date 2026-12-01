"use strict";

const crypto = require("crypto");
const RESET_LIFETIME_MS = 30 * 60 * 1000;
const REQUEST_COOLDOWN_MS = 60 * 1000;
const eligibleRoles = ["customer", "barber"];
const tokenHash = token => crypto.createHash("sha256").update(token).digest("hex");
const validToken = token => typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
const utcDateTime = date => date.toISOString().slice(0, 19).replace("T", " ");
function validatePassword(password, confirmation) {
  if (typeof password !== "string" || password.length < 8) return "Choose a password with at least 8 characters.";
  if (Buffer.byteLength(password, "utf8") > 72) return "That password is too long. Please choose a shorter password.";
  return password === confirmation ? null : "The passwords do not match.";
}


/** Password Reset Service. Dependencies and shared workflow state belong to this instance. */
class PasswordResetService {
  /** Store dependencies and initialise this service instance. */
  constructor({
    getPool,
    now = () => new Date()
  }) {
    this.getPool = getPool;
    this.now = now;
    this.issue = this.issue.bind(this);
    this.usable = this.usable.bind(this);
    this.consume = this.consume.bind(this);
    this.invalidate = this.invalidate.bind(this);
  }


  /** Issue a single-use account token while respecting cooldown and expiry rules. */
  async issue(email) {
    const connection = await this.getPool().getConnection();
    try {
      await connection.beginTransaction();
      const [[user]] = await connection.execute(`SELECT id, email FROM users
        WHERE email = ? AND role IN ('customer', 'barber') LIMIT 1 FOR UPDATE`, [email]);
      if (!user) {
        await connection.rollback();
        return null;
      }
      const issuedAt = this.now();
      const [[recent]] = await connection.execute(`SELECT user_id FROM password_reset_tokens
        WHERE user_id = ? AND issued_at > ? FOR UPDATE`, [user.id, utcDateTime(new Date(issuedAt.getTime() - REQUEST_COOLDOWN_MS))]);
      if (recent) {
        await connection.rollback();
        return null;
      }
      const token = crypto.randomBytes(32).toString("hex"),
        hash = tokenHash(token);
      await connection.execute(`INSERT INTO password_reset_tokens (user_id, token_hash, issued_at, expires_at, used_at)
        VALUES (?, ?, ?, ?, NULL) ON DUPLICATE KEY UPDATE
        token_hash = VALUES(token_hash), issued_at = VALUES(issued_at), expires_at = VALUES(expires_at), used_at = NULL`, [user.id, hash, utcDateTime(issuedAt), utcDateTime(new Date(issuedAt.getTime() + RESET_LIFETIME_MS))]);
      await connection.commit();
      return {
        email: user.email,
        token,
        hash
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }


  /** Check that an account token is current, unused, and eligible for this workflow. */
  async usable(hash) {
    if (!validToken(hash)) return false;
    const [[row]] = await this.getPool().execute(`SELECT r.user_id FROM password_reset_tokens r
      JOIN users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.used_at IS NULL
      AND r.expires_at > ? AND u.role IN ('customer', 'barber') LIMIT 1`, [hash, utcDateTime(this.now())]);
    return Boolean(row);
  }


  /** Use an account token transactionally so concurrent requests cannot reuse it. */
  async consume(hash, passwordHash) {
    const connection = await this.getPool().getConnection();
    try {
      await connection.beginTransaction();
      const [[entry]] = await connection.execute("SELECT user_id FROM password_reset_tokens WHERE token_hash = ? LIMIT 1", [hash]);
      if (!entry) {
        await connection.rollback();
        return false;
      }
      // Requests and consumption both lock the user before the reset row.
      const [[user]] = await connection.execute("SELECT id, role FROM users WHERE id = ? FOR UPDATE", [entry.user_id]);
      if (!user || !eligibleRoles.includes(user.role)) {
        await connection.rollback();
        return false;
      }
      const changedAt = utcDateTime(this.now());
      const [[reset]] = await connection.execute(`SELECT user_id FROM password_reset_tokens
        WHERE user_id = ? AND token_hash = ? AND used_at IS NULL AND expires_at > ? FOR UPDATE`, [user.id, hash, changedAt]);
      if (!reset) {
        await connection.rollback();
        return false;
      }
      await connection.execute("UPDATE users SET password_hash = ?, password_version = password_version + 1 WHERE id = ?", [passwordHash, user.id]);
      await connection.execute("UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ?", [changedAt, user.id]);
      await connection.commit();
      return true;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }


  /** Invalidate a token whose email could not be delivered or whose flow ended. */
  async invalidate(hash) {
    await this.getPool().execute("DELETE FROM password_reset_tokens WHERE token_hash = ?", [hash]);
  }
}


/** Compatibility factory; new code may construct PasswordResetService directly. */
function createResetStore(...args) {
  return new PasswordResetService(...args);
}

module.exports = {
  RESET_LIFETIME_MS,
  REQUEST_COOLDOWN_MS,
  tokenHash,
  validToken,
  utcDateTime,
  validatePassword,
  createResetStore,
  PasswordResetService
};
