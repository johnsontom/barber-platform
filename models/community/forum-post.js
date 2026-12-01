"use strict";

const Entity = require("../entity");
/** A public community discussion and its author. Database table: forum_posts. */
class ForumPost extends Entity {
  static table = "forum_posts";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "author_id", "category", "salon_id", "title", "body", "created_at", "updated_at"]);
  canEdit(user) {
    return Boolean(user && Number(user.id) === Number(this.author_id));
  }
  canDelete(user) {
    return Boolean(user && (this.canEdit(user) || user.role === "admin"));
  }
}

module.exports = ForumPost;
