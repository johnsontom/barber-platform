"use strict";

/** @file Business category validation, public selection, and filter-preserving category links. */
const ServiceCategory = require("../../models/salons/service-category");
class CategoryError extends Error {
  /** Attach an HTTP status to a domain validation error. */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function field(value, label, limit, required = true) {
  if (typeof value !== "string" || value.trim().length > limit || required && !value.trim()) {
    throw new CategoryError(`Enter a valid ${label}.`);
  }
  return value.trim();
}
function categoryInput(body, {
  creating = false
} = {}) {
  const result = {
    name: field(body.name, "category name", 80),
    staff_singular: field(body.staff_singular, "team member title", 60),
    staff_plural: field(body.staff_plural, "team title", 60),
    description: field(body.description ?? "", "description", 500, false)
  };
  if (creating) {
    result.slug = field(body.slug, "category URL name", 40);
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(result.slug) || result.slug === "all") {
      throw new CategoryError("Use lowercase letters, numbers and hyphens for the category URL name.");
    }
  }
  return result;
}
async function categories(db, {
  enabledOnly = false
} = {}) {
  const [rows] = await db.execute(`SELECT slug, name, staff_singular, staff_plural, description, enabled, sort_order
    FROM service_categories ${enabledOnly ? "WHERE enabled = 1" : ""} ORDER BY sort_order, name, slug`);
  return rows;
}
async function selectCategory(db, slug) {
  if (typeof slug !== "string" || !/^[a-z][a-z0-9-]{0,39}$/.test(slug)) throw new CategoryError("Select a valid business category.");
  const [[row]] = await db.execute("SELECT slug FROM service_categories WHERE slug = ?", [slug]);
  if (!row) throw new CategoryError("Select a valid business category.");
  return row.slug;
}
function discoverySelection(rows, requested) {
  if (requested === undefined || requested === "" || requested === "all") return null;
  if (typeof requested !== "string") throw new CategoryError("Select a valid category.");
  const row = rows.find(item => item.slug === requested && ServiceCategory.fromRow(item).isEnabled());
  if (!row) throw new CategoryError("This category is not available right now.", 404);
  return row;
}
function categoryUrl(query = {}, slug = "") {
  const params = new URLSearchParams();
  for (const name of ["q", "location", "lat", "lng", "service"]) {
    if (typeof query[name] === "string" && query[name]) params.set(name, query[name]);
  }
  if (slug) params.set("category", slug);
  return "/" + (params.size ? "?" + params : "") + "#discover";
}

module.exports = {
  CategoryError,
  categoryInput,
  categories,
  selectCategory,
  discoverySelection,
  categoryUrl
};
