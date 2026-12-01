"use strict";

const Entity = require("../entity");
/** An expiring account or messaging restriction. Database table: user_restrictions. */
class UserRestriction extends Entity {
  static table = "user_restrictions";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "user_id", "scope", "reason", "created_by", "expires_at", "revoked_at", "created_at"]);
  isActive(now = new Date()) {
    return !this.revoked_at && new Date(this.expires_at) > now;
  }
}

module.exports = UserRestriction;
