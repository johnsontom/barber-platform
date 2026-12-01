"use strict";

/** @file Read-only public salon search and customer website help. */
const {
  homeConfig
} = require("../bookings/home-visit-service");
const {
  OPENING_HOURS_LABEL
} = require("../bookings/appointment-service");
const pounds = value => "£" + Number(value || 0).toFixed(2);
const publicWhere = "s.status = 'active' AND c.enabled = 1";
const publicFrom = "FROM salons s JOIN service_categories c ON c.slug = s.category_slug";
const salonFields = `s.id, s.name, s.address, s.city, LEFT(s.description, 700) AS description,
  s.home_service_settings, c.name AS category,
  (SELECT ROUND(AVG(rating), 1) FROM reviews WHERE salon_id = s.id) AS rating,
  (SELECT COUNT(*) FROM reviews WHERE salon_id = s.id) AS review_count`;
const pattern = value => "%" + value.replace(/[=%_]/g, character => "=" + character) + "%";
function searchInput(input = {}) {
  const result = {};
  for (const key of ["query", "location", "service"]) {
    if (input[key] != null && (typeof input[key] !== "string" || input[key].length > 120)) throw new Error("Invalid search text");
    result[key] = (input[key] || "").trim();
  }
  for (const [key, max] of [["max_price", 10000], ["min_rating", 5]]) {
    if (input[key] != null && (typeof input[key] !== "number" || !Number.isFinite(input[key]) || input[key] < 0 || input[key] > max)) throw new Error("Invalid search number");
    result[key] = input[key] ?? null;
  }
  if (input.home_visit != null && typeof input.home_visit !== "boolean") throw new Error("Invalid visit type");
  result.home_visit = input.home_visit ?? null;
  if (input.sort && !["rating", "price", "name"].includes(input.sort)) throw new Error("Invalid search order");
  result.sort = input.sort || "rating";
  return result;
}
async function hydrate(db, rows, env, filter = {}) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.id);
  const [services] = await db.execute(`SELECT id, salon_id, name, price, duration_minutes,
    LEFT(description, 250) AS description FROM services WHERE salon_id IN (${ids.map(() => "?").join(",")}) ORDER BY price, id`, ids);
  return rows.map(row => {
    let homeVisits = false,
      homeCoverage = null;
    try {
      const config = homeConfig({
        ...row,
        status: "active"
      }, env);
      homeVisits = config.enabled && Boolean(config.origin);
      homeCoverage = homeVisits ? {
        max_round_trip_miles: config.maxRoundTripMiles,
        travel_bands: config.bands.map(band => ({
          up_to_miles: band.upToMiles,
          price: pounds(band.feePence / 100)
        }))
      } : null;
    } catch {/* An invalid home configuration cannot be advertised as available. */}
    const menu = services.filter(service => Number(service.salon_id) === Number(row.id));
    const matched = menu.filter(service => (!filter.service || (service.name + " " + (service.description || "")).toLowerCase().includes(filter.service.toLowerCase())) && (filter.max_price == null || Number(service.price) <= filter.max_price));
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      address: row.address,
      city: row.city,
      description: row.description || "",
      rating: row.rating == null ? null : Number(row.rating),
      review_count: Number(row.review_count),
      home_visits: homeVisits,
      home_coverage: homeCoverage,
      from_price: matched.length ? Math.min(...matched.map(service => Number(service.price))) : null,
      services: matched.slice(0, 8).map(service => ({
        id: service.id,
        name: service.name,
        price: pounds(service.price),
        duration_minutes: Number(service.duration_minutes),
        description: service.description || ""
      })),
      url: `/salons/${row.id}`,
      booking_url: `/salons/${row.id}/book`
    };
  });
}
async function searchSalons(db, input, env = process.env) {
  const filter = searchInput(input),
    conditions = [publicWhere],
    values = [];
  if (filter.location) {
    conditions.push("(s.city LIKE ? ESCAPE '=' OR s.address LIKE ? ESCAPE '=')");
    values.push(pattern(filter.location), pattern(filter.location));
  }
  for (const term of filter.query.split(/\s+/).filter(Boolean).slice(0, 8)) {
    conditions.push(`(s.name LIKE ? ESCAPE '=' OR s.city LIKE ? ESCAPE '=' OR s.address LIKE ? ESCAPE '='
      OR s.description LIKE ? ESCAPE '=' OR c.name LIKE ? ESCAPE '=' OR EXISTS
      (SELECT 1 FROM services sv WHERE sv.salon_id = s.id AND (sv.name LIKE ? ESCAPE '=' OR sv.description LIKE ? ESCAPE '=')))`);
    values.push(...Array(7).fill(pattern(term)));
  }
  const serviceConditions = ["sv.salon_id = s.id"];
  if (filter.service) {
    serviceConditions.push("(sv.name LIKE ? ESCAPE '=' OR sv.description LIKE ? ESCAPE '=')");
    values.push(pattern(filter.service), pattern(filter.service));
  }
  if (filter.max_price != null) {
    serviceConditions.push("sv.price <= ?");
    values.push(filter.max_price);
  }
  if (filter.service || filter.max_price != null) conditions.push(`EXISTS (SELECT 1 FROM services sv WHERE ${serviceConditions.join(" AND ")})`);
  if (filter.min_rating != null) {
    conditions.push("(SELECT AVG(rating) FROM reviews WHERE salon_id = s.id) >= ?");
    values.push(filter.min_rating);
  }
  const [rows] = await db.execute(`SELECT ${salonFields} ${publicFrom} WHERE ${conditions.join(" AND ")}
    ORDER BY ${filter.sort === "name" ? "s.name" : filter.sort === "price" ? "(SELECT MIN(price) FROM services WHERE salon_id = s.id) IS NULL, (SELECT MIN(price) FROM services WHERE salon_id = s.id)" : "rating DESC, review_count DESC"}, s.id LIMIT 60`, values);
  let salons = await hydrate(db, rows, env, filter);
  if (filter.home_visit != null) salons = salons.filter(salon => salon.home_visits === filter.home_visit);
  if (filter.sort === "price") salons.sort((a, b) => (a.from_price ?? Infinity) - (b.from_price ?? Infinity));
  return {
    salons: salons.slice(0, 5),
    filters: filter,
    note: "Matching public listings; prices are service prices before travel and platform booking fees. Availability must be checked on the booking page. Location matches the listed town/address, not a measured distance. Results are limited to five."
  };
}
async function salonDetails(db, id, env = process.env) {
  if (!Number.isSafeInteger(id) || id < 1 || id > 4294967295) throw new Error("Invalid salon ID");
  const [rows] = await db.execute(`SELECT ${salonFields} ${publicFrom} WHERE ${publicWhere} AND s.id = ? LIMIT 1`, [id]);
  const [salon] = await hydrate(db, rows, env);
  if (!salon) return {
    salon: null,
    note: "This salon is not publicly available."
  };
  const [team] = await db.execute(`SELECT id, full_name, speciality, LEFT(bio, 300) AS bio FROM salon_barbers
    WHERE salon_id = ? ORDER BY full_name, id LIMIT 12`, [id]);
  salon.team = team.map(person => ({
    id: person.id,
    name: person.full_name,
    speciality: person.speciality,
    bio: person.bio || "",
    url: `/barbers/${person.id}`
  }));
  return {
    salon,
    note: "Menu and team are a preview. Open the salon page for the full menu and reviews. Booking hours: " + OPENING_HOURS_LABEL + ". Individual staff schedules can differ; use the booking page to check live times."
  };
}
async function websiteHelp(db) {
  const [settings] = await db.execute("SELECT booking_type, enabled, fee_mode, fixed_pence, percentage_basis_points FROM platform_fee_settings ORDER BY booking_type");
  const feeSummary = ["salon", "home"].map(type => {
    const setting = settings.find(row => row.booking_type === type);
    return `${type === "home" ? "Home visit" : "Salon visit"}: ${!Number(setting?.enabled) ? "no platform booking fee is currently enabled" : setting.fee_mode === "percentage" ? Number(setting.percentage_basis_points) / 100 + "% of the service and travel subtotal" : pounds(Number(setting.fixed_pence) / 100)}.`;
  }).join(" ");
  return [{
    topic: "search",
    title: "Find a salon",
    answer: "Search by salon name, town, postcode or service. Explore public salon profiles for menus, prices, team members and ratings. Tell me your town, treatment and budget to narrow the results. For nearest results, use the homepage location search; location permission is optional.",
    url: "/#discover"
  }, {
    topic: "booking",
    title: "How booking works",
    answer: "Open a salon, select Book appointment, sign in or create a customer account, then choose a service, eligible professional, date and available time. Review the price and submit. If a booking fee applies, complete checkout first. Your request is pending until the salon confirms it. The assistant cannot reserve or confirm a booking; use the booking page.",
    url: "/appointments"
  }, {
    topic: "fees",
    title: "Booking fees and payment",
    answer: feeSummary + " The booking page shows your exact fee before submission. Stripe checkout collects only the Barber Finder platform fee. Service and home-travel charges are paid to the salon separately. A fee payment is not a salon confirmation. Fee settings can change; saved bookings retain their original fee.",
    url: "/#discover"
  }, {
    topic: "refunds",
    title: "Cancellations and refunds",
    answer: "Open My appointments to cancel a pending or confirmed appointment before it starts, or cancel an unpaid request. Cancelling or a salon declining a booking requests a refund of its paid platform fee. A refund may be pending or fail; check the payment page for its status. Completed appointments cannot be cancelled or refunded through this flow. This does not determine the salon's separate service-payment policy.",
    url: "/appointments"
  }, {
    topic: "home",
    title: "Home appointments",
    answer: "Home visits are offered only by salons with home visits enabled. Choose Home visit on their booking page and enter your full street address and postcode there. The website checks the road journey, travel area, staff availability and travel price before you book. Travel costs depend on the outward and return journeys. Please enter your precise home address on the booking form, rather than in this chat.",
    url: "/#discover"
  }, {
    topic: "hours",
    title: "Times and availability",
    answer: "The booking diary uses " + OPENING_HOURS_LABEL + ". Individual professional rotas and days off can reduce these hours. Check available times on the salon's booking page; a search result does not reserve a time.",
    url: "/#discover"
  }, {
    topic: "account",
    title: "Your customer account",
    answer: "You can browse without an account. Create a customer account to book, manage appointments and message salons. Sign in to see your own saved appointments. For a forgotten password, use the password recovery page. The assistant does not access private account details or ask for passwords.",
    url: "/login"
  }, {
    topic: "messages",
    title: "Talk to a salon",
    answer: "Sign in as a customer, open a salon profile and select Message salon. Your conversation stays in your Messages inbox. The assistant is automated website help; it does not send messages to salon staff.",
    url: "/messages"
  }, {
    topic: "reviews",
    title: "Reviews and community",
    answer: "Salon profiles show public salon ratings, reviews and professional profiles. Use the community forum to discuss salons and share website ideas. Ratings reflect the reviews recorded on the website; they are not a guarantee of suitability.",
    url: "/forum"
  }, {
    topic: "about",
    title: "About Barber Finder",
    answer: "Barber Finder connects customers with local salons and professionals. You can compare services, prices and public reviews, request salon or home appointments where offered, manage bookings and message salons.",
    url: "/about"
  }];
}

module.exports = {
  searchInput,
  searchSalons,
  salonDetails,
  websiteHelp,
  publicWhere,
  publicFrom
};
