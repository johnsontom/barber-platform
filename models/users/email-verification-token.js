"use strict";

const Entity = require("../entity");
/** A single-use email confirmation token stored as a hash. Database table: email_verification_tokens. */
class EmailVerificationToken extends Entity {
  static table = "email_verification_tokens";
  static primaryKey = Object.freeze(["user_id"]);
  static columns = Object.freeze(["user_id", "token_hash", "issued_at", "expires_at", "used_at"]);
  isUsable(now = new Date()) {
    return !this.used_at && new Date(this.expires_at) > now;
  }
  toJSON() {
    const record = this.toRecord();
    delete record.token_hash;
    return record;
  }
}

module.exports = EmailVerificationToken;
