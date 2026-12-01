"use strict";

const Entity = require("../entity");
/** A message sent within a customer-salon conversation. Database table: messages. */
class Message extends Entity {
  static table = "messages";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "conversation_id", "sender_id", "body", "created_at", "read_at"]);
  isFrom(userId) {
    return Number(this.sender_id) === Number(userId);
  }
  isRead() {
    return Boolean(this.read_at);
  }
}

module.exports = Message;
