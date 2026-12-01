"use strict";

const Entity = require("../entity");
/** A reply to a public discussion. Database table: forum_comments. */
class ForumComment extends Entity {
  static table = "forum_comments";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "post_id", "author_id", "body", "created_at"]);
  canEdit(user) {
    return Boolean(user && Number(user.id) === Number(this.author_id));
  }
  canDelete(user) {
    return Boolean(user && (this.canEdit(user) || user.role === "admin"));
  }
}

module.exports = ForumComment;
