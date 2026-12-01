"use strict";

const Entity = require("../entity");
/** A ChatGuard decision, review status, and any user appeal. Database table: chat_moderation_logs. */
class ModerationIncident extends Entity {
  static table = "chat_moderation_logs";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "conversation_id", "user_id", "request_hash", "message_body", "categories", "level", "blocked", "review_status", "appeal_text", "appealed_at", "created_at"]);
  isBlocked() {
    return Number(this.blocked) === 1;
  }
  isOpen() {
    return this.review_status === "open";
  }
}

module.exports = ModerationIncident;
