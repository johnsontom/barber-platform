"use strict";

/** @file Independent paging and links for customer appointment cards. */
const APPOINTMENTS_PER_PAGE = 5;
const SECTIONS = ["pending", "upcoming", "ongoing", "confirmed", "cancelled", "completed"];
function requestedPage(value) {
  if (typeof value !== "string" || !/^[1-9]\d{0,14}$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) ? page : 1;
}
function paginateCustomerAppointments(sections, query = {}) {
  const pagedSections = {},
    pagination = {};
  for (const section of SECTIONS) {
    const rows = sections[section];
    const total = rows.length;
    const pages = Math.max(1, Math.ceil(total / APPOINTMENTS_PER_PAGE));
    const page = Math.min(requestedPage(query[`${section}_page`]), pages);
    const offset = (page - 1) * APPOINTMENTS_PER_PAGE;
    pagedSections[section] = rows.slice(offset, offset + APPOINTMENTS_PER_PAGE);
    pagination[section] = {
      total,
      pages,
      page,
      start: total ? offset + 1 : 0,
      end: Math.min(offset + APPOINTMENTS_PER_PAGE, total)
    };
  }
  function pageUrl(section, target) {
    const params = new URLSearchParams();
    if (query.booking === "created") params.set("booking", "created");
    if (query.appointment === "cancelled") params.set("appointment", "cancelled");
    for (const name of SECTIONS) {
      const page = name === section ? target : pagination[name].page;
      if (page > 1) params.set(`${name}_page`, String(page));
    }
    return `/dashboard${params.size ? `?${params}` : ""}#appointments-${section}`;
  }
  for (const section of SECTIONS) {
    const result = pagination[section];
    result.previous = result.page > 1 ? pageUrl(section, result.page - 1) : null;
    result.next = result.page < result.pages ? pageUrl(section, result.page + 1) : null;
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
        href: pageUrl(section, page)
      });
      previous = page;
    }
  }
  return {
    sections: pagedSections,
    pagination
  };
}

module.exports = {
  APPOINTMENTS_PER_PAGE,
  paginateCustomerAppointments
};
