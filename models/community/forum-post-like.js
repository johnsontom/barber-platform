"use strict";

const Entity = require("../entity");
/** A member's like on a discussion. Database table: forum_post_likes. */
class ForumPostLike extends Entity {
  static table = "forum_post_likes";
  static primaryKey = Object.freeze(["post_id", "user_id"]);
  static columns = Object.freeze(["post_id", "user_id"]);
  belongsToUser(userId) {
    return Number(this.user_id) === Number(userId);
  }
}

module.exports = ForumPostLike;
