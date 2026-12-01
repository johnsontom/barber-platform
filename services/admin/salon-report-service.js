"use strict";

/** @file Validated administrator report filters, directory queries, summaries, and pagination. */
const {
  parseDateOnly,
  formatDateOnly,
  positiveInteger,
  parseBookingReference,
  bookingReference,
  OPENING_HOURS
} = require("../bookings/appointment-service");
const {
  weeklyForDisplay
} = require("../availability/availability-service");
const {
  homeConfig
} = require("../bookings/home-visit-service");
const PAGE_SIZE = 20;
const TABS = ["overview", "finance", "bookings", "customers", "team", "services", "reviews", "gallery"];
class FilterError extends Error {
  /** Attach an HTTP status to a domain validation error. */
  constructor(message) {
    super(message);
    this.status = 400;
  }
}
function text(value, name, limit = 100) {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || value.length > limit) throw new FilterError(`Enter a valid ${name}.`);
  return value.trim();
}
function choice(value, name, allowed, fallback = "") {
  const result = text(value, name);
  if (result && !allowed.includes(result)) throw new FilterError(`Choose a valid ${name}.`);
  return result || fallback;
}
function pageNumber(value) {
  return typeof value === "string" && /^\d{1,9}$/.test(value) ? Math.max(1, Number(value)) : 1;
}
function filters(query = {}) {
  const start = text(query.start_date, "start date"),
    end = text(query.end_date, "end date");
  const startDate = start ? parseDateOnly(start) : null,
    endDate = end ? parseDateOnly(end) : null;
  if (start && !startDate || end && !endDate || startDate && endDate && startDate > endDate) {
    throw new FilterError("Choose valid dates, with the end date on or after the start date.");
  }
  if (endDate) endDate.setDate(endDate.getDate() + 1);
  const result = {
    q: text(query.q, "search term"),
    start_date: start,
    end_date: end,
    endExclusive: endDate ? formatDateOnly(endDate) : "",
    page: pageNumber(query.page),
    override_page: pageNumber(query.override_page),
    tab: choice(query.tab, "section", TABS, "overview"),
    status: choice(query.status, "booking status", ["awaiting_payment", "pending", "confirmed", "completed", "cancelled"]),
    booking_type: choice(query.booking_type, "visit type", ["salon", "home"]),
    review_type: choice(query.review_type, "review type", ["salon", "barber"]),
    rating: choice(query.rating, "rating", ["1", "2", "3", "4", "5"])
  };
  for (const field of ["customer_id", "service_id", "barber_id"]) {
    const value = text(query[field], field.replace("_", " "), 10);
    if (value && (!/^\d+$/.test(value) || !positiveInteger(value) || Number(value) > 4294967295)) throw new FilterError(`Enter a valid ${field.replace("_", " ")}.`);
    result[field] = value;
  }
  return result;
}
function dateWhere(column, filter, conditions, values) {
  if (filter.start_date) {
    conditions.push(`${column} >= ?`);
    values.push(filter.start_date);
  }
  if (filter.endExclusive) {
    conditions.push(`${column} < ?`);
    values.push(filter.endExclusive);
  }
}
function searchWhere(columns, query, conditions, values, referenceColumn) {
  if (!query) return;
  // Treat %, _ and the escape character as literal user text.
  const term = "%" + query.replace(/[=%_]/g, character => "=" + character) + "%";
  const parts = columns.map(column => `${column} LIKE ? ESCAPE '='`);
  values.push(...columns.map(() => term));
  const reference = referenceColumn && parseBookingReference(query);
  if (reference) {
    parts.push(`${referenceColumn} = ?`);
    values.push(reference);
  }
  conditions.push(`(${parts.join(" OR ")})`);
}
function url(path, state = {}, changes = {}, anchor = "") {
  const params = new URLSearchParams();
  const merged = {
    ...state,
    ...changes
  };
  for (const name of ["tab", "q", "start_date", "end_date", "status", "salon_status", "category_slug", "sort", "booking_type", "customer_id", "service_id", "barber_id", "review_type", "rating", "page", "override_page"]) {
    if (merged[name] && !(["page", "override_page"].includes(name) && Number(merged[name]) === 1)) params.set(name, String(merged[name]));
  }
  return path + (params.size ? "?" + params.toString() : "") + (anchor ? "#" + anchor : "");
}
const money = value => new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP"
}).format(Number(value) || 0);
function date(value, withTime = true) {
  if (!value) return "Not recorded";
  const parsed = value instanceof Date ? value : new Date(String(value).replace(" ", "T"));
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString("en-GB", {
    dateStyle: "medium",
    ...(withTime ? {
      timeStyle: "short"
    } : {})
  });
}
function asset(value) {
  if (typeof value !== "string") return null;
  return /^\/(?!\/)/.test(value) || /^https?:\/\//i.test(value) ? value : null;
}
function periodLabel(filter) {
  return filter.start_date || filter.end_date ? `${filter.start_date || "First record"} to ${filter.end_date || "Latest record"}` : "All time";
}
async function paginate(db, select, from, values, requestedPage = 1, pageSize = PAGE_SIZE) {
  const [[count]] = await db.execute(`SELECT COUNT(*) AS total FROM (${select} ${from}) counted_records`, values);
  const total = Number(count.total) || 0,
    pages = Math.max(1, Math.ceil(total / pageSize)),
    page = Math.min(requestedPage, pages);
  const [rows] = await db.execute(`${select} ${from} LIMIT ? OFFSET ?`, [...values, pageSize, (page - 1) * pageSize]);
  return {
    rows,
    total,
    pages,
    page,
    start: total ? (page - 1) * pageSize + 1 : 0,
    end: Math.min(page * pageSize, total)
  };
}
const bookingJoins = `FROM appointments a LEFT JOIN services sv ON sv.id = a.service_id
  LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
  LEFT JOIN booking_payments p ON p.appointment_id = a.id
  LEFT JOIN booking_refunds r ON r.payment_id = p.id`;
const totalValue = "COALESCE(q.quoted_total, sv.price, 0)";
const serviceValue = "COALESCE(q.service_price, sv.price, 0)";
const travelValue = "COALESCE(q.travel_fee, 0)";
// Both payment joins are one-to-one by schema. Use the original fee snapshot,
// and subtract only successful refunds, independently of appointment status.
const collectedFee = "CASE WHEN p.status = 'paid' THEN p.fee_pence ELSE 0 END";
const refundedFee = "CASE WHEN p.status = 'paid' AND r.status = 'succeeded' THEN r.refund_pence ELSE 0 END";
const retainedFee = `(${collectedFee}) - (${refundedFee})`;
const bookingMetrics = `COUNT(*) AS bookings,
  COALESCE(SUM(${collectedFee}), 0) AS collected_fee_pence,
  COALESCE(SUM(${refundedFee}), 0) AS refunded_fee_pence,
  COALESCE(SUM(${retainedFee}), 0) AS retained_fee_pence,
  COALESCE(SUM(CASE WHEN p.status = 'paid' AND r.status = 'pending' THEN r.refund_pence ELSE 0 END), 0) AS pending_refund_pence,
  COALESCE(SUM(CASE WHEN p.status = 'paid' AND r.status = 'failed' THEN r.refund_pence ELSE 0 END), 0) AS failed_refund_pence,
  COALESCE(SUM(a.status = 'completed'), 0) AS completed,
  COALESCE(SUM(a.status = 'pending'), 0) AS pending,
  COALESCE(SUM(a.status = 'confirmed'), 0) AS confirmed,
  COALESCE(SUM(a.status = 'cancelled'), 0) AS cancelled,
  COALESCE(SUM(CASE WHEN a.status = 'completed' THEN ${totalValue} ELSE 0 END), 0) AS completed_value,
  COALESCE(SUM(CASE WHEN a.status = 'completed' THEN ${serviceValue} ELSE 0 END), 0) AS service_value,
  COALESCE(SUM(CASE WHEN a.status = 'completed' THEN ${travelValue} ELSE 0 END), 0) AS travel_value,
  COALESCE(SUM(CASE WHEN a.status = 'confirmed' THEN ${totalValue} ELSE 0 END), 0) AS confirmed_value,
  COALESCE(SUM(CASE WHEN a.status = 'pending' THEN ${totalValue} ELSE 0 END), 0) AS pending_value,
  COALESCE(SUM(CASE WHEN a.status = 'cancelled' THEN ${totalValue} ELSE 0 END), 0) AS cancelled_value,
  COUNT(DISTINCT a.customer_id) AS customers,
  COUNT(DISTINCT CASE WHEN a.status = 'completed' THEN a.customer_id END) AS served_customers,
  COALESCE(SUM(q.booking_type = 'home'), 0) AS home_bookings,
  COALESCE(SUM(q.appointment_id IS NULL AND a.status = 'completed'), 0) AS legacy_completed,
  MIN(a.appointment_at) AS first_booking, MAX(a.appointment_at) AS last_booking`;
async function platformSummary(db) {
  const [[summary]] = await db.execute(`SELECT COUNT(*) AS salons,
    COALESCE(SUM(status = 'active'), 0) AS active_salons,
    (SELECT COUNT(*) FROM users WHERE role = 'barber' AND approval_status = 'pending') AS pending_owners,
    (SELECT COALESCE(SUM(CASE WHEN a.status = 'completed' THEN ${totalValue} ELSE 0 END), 0) ${bookingJoins}) AS completed_value,
    (SELECT COALESCE(SUM(${retainedFee}), 0) ${bookingJoins}) AS retained_fee_pence,
    (SELECT COUNT(*) FROM appointments WHERE status = 'pending') AS pending_bookings FROM salons`);
  return summary;
}
async function directory(db, filter, query = {}) {
  const state = {
    ...filter,
    salon_status: choice(query.salon_status, "salon status", ["active", "suspended", "banned", "deleted"]),
    sort: choice(query.sort, "sort order", ["revenue", "fees", "bookings", "name", "newest"], "revenue")
  };
  state.category_slug = text(query.category_slug, "category", 40);
  if (state.category_slug && !/^[a-z][a-z0-9-]{0,39}$/.test(state.category_slug)) throw new FilterError("Choose a valid category.");
  const bookingConditions = ["1 = 1"],
    values = [];
  dateWhere("a.appointment_at", state, bookingConditions, values);
  const conditions = ["1 = 1"];
  if (state.category_slug) {
    conditions.push("s.category_slug = ?");
    values.push(state.category_slug);
  }
  if (state.salon_status) {
    conditions.push("s.status = ?");
    values.push(state.salon_status);
  }
  searchWhere(["s.name", "s.city", "s.address", "u.full_name", "u.email", "CAST(s.id AS CHAR)"], state.q, conditions, values);
  const order = {
    revenue: "completed_value DESC, bookings DESC, s.id DESC",
    fees: "retained_fee_pence DESC, bookings DESC, s.id DESC",
    bookings: "bookings DESC, s.id DESC",
    name: "s.name ASC, s.id ASC",
    newest: "s.created_at DESC, s.id DESC"
  }[state.sort];
  const select = `SELECT s.id, s.name, s.address, s.city, s.status, s.created_at, s.owner_id, s.category_slug, categories.name AS category_name, categories.enabled AS category_enabled,
    u.full_name AS owner_name, u.email AS owner_email, u.approval_status AS owner_approval,
    COALESCE(bk.completed_value, 0) AS completed_value, COALESCE(bk.bookings, 0) AS bookings,
    COALESCE(bk.collected_fee_pence, 0) AS collected_fee_pence, COALESCE(bk.refunded_fee_pence, 0) AS refunded_fee_pence,
    COALESCE(bk.retained_fee_pence, 0) AS retained_fee_pence,
    COALESCE(bk.completed, 0) AS completed, COALESCE(bk.pending, 0) AS pending, COALESCE(bk.customers, 0) AS customers,
    (SELECT COUNT(*) FROM services WHERE salon_id = s.id) AS services,
    (SELECT COUNT(*) FROM salon_barbers WHERE salon_id = s.id) AS barbers,
    (SELECT AVG(rating) FROM reviews WHERE salon_id = s.id) AS rating`;
  const from = `FROM salons s JOIN service_categories categories ON categories.slug = s.category_slug LEFT JOIN users u ON u.id = s.owner_id
    LEFT JOIN (SELECT a.salon_id, ${bookingMetrics} ${bookingJoins}
      WHERE ${bookingConditions.join(" AND ")} GROUP BY a.salon_id) bk ON bk.salon_id = s.id
    WHERE ${conditions.join(" AND ")} ORDER BY ${order}`;
  return {
    state,
    results: await paginate(db, select, from, values, state.page)
  };
}
async function salonRecord(db, id) {
  const [[salon]] = await db.execute(`SELECT s.*, u.full_name AS owner_name, u.email AS owner_email,
    u.role AS owner_role, u.approval_status AS owner_approval, u.created_at AS owner_created_at
    FROM salons s LEFT JOIN users u ON u.id = s.owner_id WHERE s.id = ? LIMIT 1`, [id]);
  return salon;
}
async function bookingSummary(db, id, filter) {
  const conditions = ["a.salon_id = ?"],
    values = [id];
  dateWhere("a.appointment_at", filter, conditions, values);
  const [[summary]] = await db.execute(`SELECT ${bookingMetrics} ${bookingJoins} WHERE ${conditions.join(" AND ")}`, values);
  return summary;
}
async function salonSummary(db, id, filter) {
  const reviewConditions = ["salon_id = ?"],
    reviewValues = [id];
  dateWhere("created_at", filter, reviewConditions, reviewValues);
  const barberReviewConditions = ["b.salon_id = ?"],
    barberReviewValues = [id];
  dateWhere("r.created_at", filter, barberReviewConditions, barberReviewValues);
  const results = await Promise.all([bookingSummary(db, id, filter), db.execute(`SELECT
      (SELECT COUNT(*) FROM services WHERE salon_id = ?) AS services,
      (SELECT COUNT(*) FROM salon_barbers WHERE salon_id = ?) AS barbers,
      (SELECT COUNT(*) FROM salon_images WHERE salon_id = ?) AS images,
      (SELECT COUNT(DISTINCT w.barber_id) FROM barber_weekly_availability w JOIN salon_barbers b ON b.id = w.barber_id WHERE b.salon_id = ?) AS saved_rotas`, [id, id, id, id]), db.execute(`SELECT COUNT(*) AS count, AVG(rating) AS average, MAX(created_at) AS latest FROM reviews WHERE ${reviewConditions.join(" AND ")}`, reviewValues), db.execute(`SELECT COUNT(*) AS count, AVG(r.rating) AS average, MAX(r.created_at) AS latest
      FROM barber_reviews r JOIN salon_barbers b ON b.id = r.barber_id WHERE ${barberReviewConditions.join(" AND ")}`, barberReviewValues), db.execute(`SELECT COUNT(*) AS conversations,
      (SELECT COUNT(*) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.salon_id = ?) AS messages,
      (SELECT MAX(m.created_at) FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.salon_id = ?) AS last_message
      FROM conversations WHERE salon_id = ?`, [id, id, id])]);
  const [bookings, [[inventory]], [[salonReviews]], [[barberReviews]], [[messaging]]] = results;
  const lifetime = filter.start_date || filter.end_date ? await bookingSummary(db, id, {}) : bookings;
  return {
    bookings,
    inventory,
    salonReviews,
    barberReviews,
    messaging,
    lifetime
  };
}
async function section(db, id, filter) {
  const values = [id],
    conditions = ["a.salon_id = ?"];
  dateWhere("a.appointment_at", filter, conditions, values);
  const rangeValues = [...values],
    rangeWhere = conditions.join(" AND ");
  if (filter.tab === "finance") {
    return paginate(db, `SELECT DATE_FORMAT(a.appointment_at, '%Y-%m') AS month, ${bookingMetrics}`, `${bookingJoins} WHERE ${rangeWhere} GROUP BY month ORDER BY month DESC`, values, filter.page);
  }
  if (filter.tab === "bookings") {
    if (filter.status) {
      conditions.push("a.status = ?");
      values.push(filter.status);
    }
    if (filter.booking_type) {
      conditions.push("COALESCE(q.booking_type, 'salon') = ?");
      values.push(filter.booking_type);
    }
    for (const field of ["customer_id", "service_id", "barber_id"]) {
      if (filter[field]) {
        conditions.push(`a.${field} = ?`);
        values.push(Number(filter[field]));
      }
    }
    searchWhere(["c.full_name", "c.email", "sv.name", "b.full_name", "a.notes", "q.service_address"], filter.q, conditions, values, "a.id");
    const result = await paginate(db, `SELECT a.id, a.customer_id, a.service_id, a.barber_id, a.appointment_at, a.created_at, a.status, a.notes,
      c.full_name AS customer_name, c.email AS customer_email, sv.name AS service_name, b.full_name AS barber_name,
      COALESCE(q.booking_type, 'salon') AS booking_type, ${totalValue} AS total_value, ${serviceValue} AS service_value,
      p.id AS payment_id, COALESCE(p.fee_pence, 0) AS booking_fee_pence, p.status AS payment_status, p.paid_at,
      r.status AS refund_status, r.refunded_at, ${collectedFee} AS collected_fee_pence,
      ${refundedFee} AS refunded_fee_pence, ${retainedFee} AS retained_fee_pence,
      ${travelValue} AS travel_value, COALESCE(q.service_duration_minutes, sv.duration_minutes) AS duration,
      q.appointment_id AS snapshot_id, q.service_address, q.outbound_distance_meters, q.return_distance_meters,
      q.round_trip_distance_meters, q.outbound_duration_minutes, q.return_duration_minutes,
      q.estimated_departure_at, q.estimated_completion_at, q.estimated_return_at, q.reserved_start, q.reserved_end, q.quoted_at, q.quote_version`, `${bookingJoins} LEFT JOIN users c ON c.id = a.customer_id LEFT JOIN salon_barbers b ON b.id = a.barber_id
      WHERE ${conditions.join(" AND ")} ORDER BY a.appointment_at DESC, a.id DESC`, values, filter.page);
    result.rows = result.rows.map(row => ({
      ...row,
      reference: bookingReference(row.id)
    }));
    return result;
  }
  if (filter.tab === "customers") {
    searchWhere(["c.full_name", "c.email", "CAST(c.id AS CHAR)"], filter.q, conditions, values);
    return paginate(db, `SELECT c.id, c.full_name, c.email, c.created_at, ${bookingMetrics}`, `${bookingJoins} JOIN users c ON c.id = a.customer_id WHERE ${conditions.join(" AND ")}
      GROUP BY c.id, c.full_name, c.email, c.created_at ORDER BY completed_value DESC, c.id ASC`, values, filter.page);
  }
  if (filter.tab === "services" || filter.tab === "team") {
    const team = filter.tab === "team",
      alias = team ? "b" : "s",
      table = team ? "salon_barbers" : "services",
      key = team ? "barber_id" : "service_id";
    const profileConditions = [`${alias}.salon_id = ?`],
      profileValues = [...rangeValues, id];
    searchWhere(team ? ["b.full_name", "b.speciality", "b.bio", "CAST(b.id AS CHAR)"] : ["s.name", "s.description", "CAST(s.id AS CHAR)"], filter.q, profileConditions, profileValues);
    const select = `SELECT ${alias}.*, COALESCE(bk.bookings, 0) AS bookings, COALESCE(bk.completed, 0) AS completed,
      COALESCE(bk.completed_value, 0) AS completed_value, COALESCE(bk.service_value, 0) AS service_value,
      COALESCE(bk.travel_value, 0) AS travel_value, bk.last_booking`;
    const results = await paginate(db, select, `FROM ${table} ${alias}
      LEFT JOIN (SELECT a.${key}, ${bookingMetrics} ${bookingJoins} WHERE ${rangeWhere} GROUP BY a.${key}) bk ON bk.${key} = ${alias}.id
      WHERE ${profileConditions.join(" AND ")} ORDER BY completed_value DESC, ${alias}.id ASC`, profileValues, filter.page);
    if (!team) return results;
    const ids = results.rows.map(row => row.id);
    let weekly = [],
      ratings = [];
    if (ids.length) {
      const placeholders = ids.map(() => "?").join(",");
      const ratingConditions = ["b.salon_id = ?", `b.id IN (${placeholders})`],
        ratingValues = [id, ...ids];
      dateWhere("r.created_at", filter, ratingConditions, ratingValues);
      const data = await Promise.all([db.execute(`SELECT w.* FROM barber_weekly_availability w JOIN salon_barbers b ON b.id = w.barber_id
          WHERE b.salon_id = ? AND b.id IN (${placeholders})`, [id, ...ids]), db.execute(`SELECT b.id AS barber_id, COUNT(r.id) AS review_count, AVG(r.rating) AS rating
          FROM barber_reviews r JOIN salon_barbers b ON b.id = r.barber_id WHERE ${ratingConditions.join(" AND ")} GROUP BY b.id`, ratingValues)]);
      [weekly, ratings] = data.map(result => result[0]);
    }
    results.rows = results.rows.map(row => {
      const saved = weekly.filter(day => Number(day.barber_id) === Number(row.id));
      return {
        ...row,
        ...ratings.find(rating => Number(rating.barber_id) === Number(row.id)),
        rotaSaved: saved.length > 0,
        weekly: weeklyForDisplay({
          weekly: saved
        }, OPENING_HOURS)
      };
    });
    const overrideConditions = ["b.salon_id = ?"],
      overrideValues = [id];
    dateWhere("d.availability_date", filter, overrideConditions, overrideValues);
    searchWhere(["b.full_name", "CAST(b.id AS CHAR)"], filter.q, overrideConditions, overrideValues);
    results.overrides = await paginate(db, `SELECT b.id AS barber_id, b.full_name, DATE_FORMAT(d.availability_date, '%Y-%m-%d') AS date_value,
      d.is_working, d.start_time, d.end_time`, `FROM barber_availability_dates d JOIN salon_barbers b ON b.id = d.barber_id
      WHERE ${overrideConditions.join(" AND ")} ORDER BY d.availability_date DESC, b.id ASC`, overrideValues, filter.override_page);
    return results;
  }
  if (filter.tab === "reviews") {
    const branches = [],
      params = [];
    for (const kind of ["salon", "barber"]) {
      if (filter.review_type && filter.review_type !== kind) continue;
      const where = [kind === "salon" ? "r.salon_id = ?" : "b.salon_id = ?"],
        branchValues = [id];
      dateWhere("r.created_at", filter, where, branchValues);
      if (filter.rating) {
        where.push("r.rating = ?");
        branchValues.push(Number(filter.rating));
      }
      searchWhere(["c.full_name", "c.email", "r.comment", ...(kind === "barber" ? ["b.full_name"] : []), "CAST(r.id AS CHAR)"], filter.q, where, branchValues);
      branches.push(`SELECT r.id, r.customer_id, r.rating, r.comment, r.created_at, c.full_name AS customer_name, c.email AS customer_email,
        '${kind}' AS review_type, ${kind === "barber" ? "b.full_name" : "NULL"} AS barber_name
        FROM ${kind === "barber" ? "barber_reviews" : "reviews"} r JOIN users c ON c.id = r.customer_id
        ${kind === "barber" ? "JOIN salon_barbers b ON b.id = r.barber_id" : ""} WHERE ${where.join(" AND ")}`);
      params.push(...branchValues);
    }
    return paginate(db, "SELECT *", `FROM (${branches.join(" UNION ALL ")}) feedback ORDER BY created_at DESC, review_type, id DESC`, params, filter.page);
  }
  if (filter.tab === "gallery") {
    const where = ["salon_id = ?"],
      params = [id];
    dateWhere("created_at", filter, where, params);
    searchWhere(["image_url", "CAST(id AS CHAR)"], filter.q, where, params);
    return paginate(db, "SELECT id, image_url, created_at", `FROM salon_images WHERE ${where.join(" AND ")} ORDER BY created_at DESC, id DESC`, params, filter.page);
  }
  return null;
}
function visitSettings(salon) {
  try {
    const config = homeConfig(salon);
    return {
      enabled: config.enabled,
      originReady: Boolean(config.origin),
      maxRoundTripMiles: config.maxRoundTripMiles,
      bands: config.bands,
      departureBufferMinutes: config.departureBufferMinutes,
      returnBufferMinutes: config.returnBufferMinutes
    };
  } catch {
    return {
      error: "Home-visit settings need attention."
    };
  }
}

module.exports = {
  PAGE_SIZE,
  TABS,
  FilterError,
  filters,
  text,
  choice,
  searchWhere,
  paginate,
  url,
  money,
  date,
  asset,
  periodLabel,
  platformSummary,
  directory,
  salonRecord,
  salonSummary,
  section,
  visitSettings
};
