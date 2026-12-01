"use strict";

const Entity = require("../entity");
/** A member's like on a discussion reply. Database table: forum_comment_likes. */
class ForumCommentLike extends Entity {
  static table = "forum_comment_likes";
  static primaryKey = Object.freeze(["comment_id", "user_id"]);
  static columns = Object.freeze(["comment_id", "user_id"]);
  belongsToUser(userId) {
    return Number(this.user_id) === Number(userId);
  }
}

module.exports = ForumCommentLike;
