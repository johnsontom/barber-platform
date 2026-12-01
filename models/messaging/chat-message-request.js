"use strict";

const Entity = require("../entity");
/** A send-request identity preventing duplicate message creation. Database table: chat_message_requests. */
class ChatMessageRequest extends Entity {
  static table = "chat_message_requests";
  static primaryKey = Object.freeze(["user_id", "request_hash"]);
  static columns = Object.freeze(["user_id", "request_hash", "message_id", "created_at"]);
  belongsToUser(userId) {
    return Number(this.user_id) === Number(userId);
  }
}

module.exports = ChatMessageRequest;
