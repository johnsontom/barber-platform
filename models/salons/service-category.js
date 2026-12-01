"use strict";

const Entity = require("../entity");
/** A discoverable business category and its staff labels. Database table: service_categories. */
class ServiceCategory extends Entity {
  static table = "service_categories";
  static primaryKey = Object.freeze(["slug"]);
  static columns = Object.freeze(["slug", "name", "staff_singular", "staff_plural", "description", "enabled", "sort_order", "created_at"]);
  isEnabled() {
    return Number(this.enabled) === 1;
  }
  contains(salon) {
    return salon.category_slug === this.slug;
  }
}

module.exports = ServiceCategory;
