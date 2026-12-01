"use strict";

/** @file Independent pagination for manager and customer appointment sections. */
const APPOINTMENTS_PER_PAGE = 5;
const SEARCH_FIELDS = ["reference", "salon_name", "salon_address", "salon_city", "service_name", "barber_name", "customer_name", "customer_email", "barber_email", "status", "statusLabel", "bookingTypeLabel", "when", "notes", "service_address"];
function requestedPage(value) {
  if (typeof value !== "string" || !/^[1-9]\d{0,14}$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}
function paginateAppointmentLists(sections, query = {}, {
  pathname,
  anchors
}) {
  const searchQuery = typeof query.q === "string" ? query.q.trim().slice(0, 120) : "";
  const needle = searchQuery.toLocaleLowerCase("en-GB");
  const keys = Object.keys(sections),
    paged = {},
    pagination = {};
  let matchedCount = 0;
  for (const key of keys) {
    const matches = needle ? sections[key].filter(appointment => SEARCH_FIELDS.some(field => String(appointment[field] ?? "").toLocaleLowerCase("en-GB").includes(needle))) : sections[key];
    const total = matches.length;
    matchedCount += total;
    const pages = Math.max(1, Math.ceil(total / APPOINTMENTS_PER_PAGE));
    const page = Math.min(requestedPage(query[`${key}_page`]), pages);
    const offset = (page - 1) * APPOINTMENTS_PER_PAGE;
    paged[key] = matches.slice(offset, offset + APPOINTMENTS_PER_PAGE);
    pagination[key] = {
      total,
      pages,
      page,
      start: total ? offset + 1 : 0,
      end: Math.min(offset + APPOINTMENTS_PER_PAGE, total)
    };
  }
  function pageUrl(section, target) {
    const params = new URLSearchParams();
    if (searchQuery) params.set("q", searchQuery);
    for (const key of keys) {
      const page = key === section ? target : pagination[key].page;
      if (page > 1) params.set(`${key}_page`, String(page));
    }
    return `${pathname}${params.size ? `?${params}` : ""}#${anchors[section]}`;
  }
  for (const key of keys) {
    const result = pagination[key];
    result.previous = result.page > 1 ? pageUrl(key, result.page - 1) : null;
    result.next = result.page < result.pages ? pageUrl(key, result.page + 1) : null;
    const visible = new Set([1, result.pages]);
    for (let page = Math.max(1, result.page - 1); page <= Math.min(result.pages, result.page + 1); page++) visible.add(page);
    result.links = [];
    let previous = 0;
    for (const page of [...visible].sort((a, b) => a - b)) {
      if (previous && page - previous > 1) result.links.push({
        gap: true
      });
      result.links.push({
        page,
        current: page === result.page,
        href: pageUrl(key, page)
      });
      previous = page;
    }
  }
  return {
    sections: paged,
    pagination,
    searchQuery,
    matchedCount
  };
}

module.exports = {
  APPOINTMENTS_PER_PAGE,
  paginateAppointmentLists
};
