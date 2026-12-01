"use strict";

const Entity = require("../entity");
/** A saved platform notice addressed to one user. Database table: platform_notifications. */
class PlatformNotification extends Entity {
  static table = "platform_notifications";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "notice_key", "user_id", "appointment_id", "body", "created_at"]);
  belongsToUser(userId) {
    return Number(this.user_id) === Number(userId);
  }
}

module.exports = PlatformNotification;
