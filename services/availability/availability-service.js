"use strict";

/** @file Recurring shifts, date overrides, home-visit hours, and booking-safe rota changes. */
const WEEK_DAYS = [{
  day: 1,
  name: "Monday"
}, {
  day: 2,
  name: "Tuesday"
}, {
  day: 3,
  name: "Wednesday"
}, {
  day: 4,
  name: "Thursday"
}, {
  day: 5,
  name: "Friday"
}, {
  day: 6,
  name: "Saturday"
}, {
  day: 0,
  name: "Sunday"
}];
class AvailabilityError extends Error {
  /** Attach an HTTP status to a domain validation error. */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function minutes(value) {
  if (typeof value !== "string" || !/^\d{2}:\d{2}(?::00)?$/.test(value)) return null;
  const [hour, minute] = value.split(":").map(Number);
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
}
function availabilityTables(bookingType = "salon") {
  if (!["salon", "home"].includes(bookingType)) throw new AvailabilityError("Choose salon or home-visit availability.");
  return bookingType === "home" ? {
    weekly: "barber_home_weekly_availability",
    dates: "barber_home_availability_dates"
  } : {
    weekly: "barber_weekly_availability",
    dates: "barber_availability_dates"
  };
}
function validateShift(input, label, salonHours, bookingType = "salon") {
  if (!["0", "1"].includes(input?.is_working)) {
    throw new AvailabilityError(`Choose working or day off for ${label}.`);
  }
  if (input.is_working === "0") return {
    is_working: 0,
    start_time: null,
    end_time: null
  };
  const start = minutes(input.start_time),
    end = minutes(input.end_time);
  if (start === null || end === null || start >= end) {
    throw new AvailabilityError(`${label}: enter a valid start and finish, with finish after start.`);
  }
  if (bookingType !== "home" && (start < minutes(salonHours.open) || end > minutes(salonHours.close))) {
    throw new AvailabilityError(`${label}: the shift must fit within salon hours (${salonHours.open} to ${salonHours.close}).`);
  }
  return {
    is_working: 1,
    start_time: input.start_time.slice(0, 5),
    end_time: input.end_time.slice(0, 5)
  };
}
async function loadAvailability(connection, barberId, bookingType = "salon") {
  const tables = availabilityTables(bookingType);
  const [weekly] = await connection.execute(`SELECT weekday, is_working, start_time, end_time FROM ${tables.weekly} WHERE barber_id = ?`, [barberId]);
  const [overrides] = await connection.execute(`SELECT DATE_FORMAT(availability_date, '%Y-%m-%d') AS date_value, is_working, start_time, end_time
     FROM ${tables.dates} WHERE barber_id = ? ORDER BY availability_date`, [barberId]);
  return {
    weekly,
    overrides
  };
}
function weeklyForDisplay(availability, openingHours, bookingType = "salon") {
  return WEEK_DAYS.map(({
    day,
    name
  }) => {
    const saved = availability.weekly.find(row => Number(row.weekday) === day);
    return {
      day,
      name,
      is_working: saved ? Number(saved.is_working) : 1,
      start_time: saved?.start_time?.slice(0, 5) || (bookingType === "home" ? "" : openingHours[day].open),
      end_time: saved?.end_time?.slice(0, 5) || (bookingType === "home" ? "" : openingHours[day].close),
      salonHours: openingHours[day],
      saved: Boolean(saved)
    };
  });
}
function workingHours(availability, dateValue, weekday, salonHours, bookingType = "salon") {
  const override = availability.overrides.find(row => row.date_value === dateValue);
  const weekly = availability.weekly.find(row => Number(row.weekday) === weekday);
  const row = override || weekly;
  if (row && !Number(row.is_working)) return null;
  if (!row && bookingType === "home") return {
    openMinutes: 0,
    closeMinutes: 1440,
    source: "default"
  };
  const start = row ? minutes(row.start_time) : minutes(salonHours.open);
  const end = row ? minutes(row.end_time) : minutes(salonHours.close);
  if (start === null || end === null) return null;
  const openMinutes = bookingType === "home" ? start : Math.max(start, minutes(salonHours.open));
  const closeMinutes = bookingType === "home" ? end : Math.min(end, minutes(salonHours.close));
  if (openMinutes >= closeMinutes) return null;
  return {
    openMinutes,
    closeMinutes,
    source: override ? "date" : weekly ? "weekly" : "default"
  };
}
function availabilityCoversBlock(availability, start, end, openingHours, bookingType = "salon") {
  if (!Number.isFinite(start?.getTime()) || !Number.isFinite(end?.getTime()) || end <= start) return false;
  // Check every local calendar day touched by the appointment's treatment.
  // A missing home shift imposes no hours; travel is checked for overlaps separately.
  let day = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (day < end) {
    const nextDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
    const dateValue = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
    const shift = workingHours(availability, dateValue, day.getDay(), openingHours[day.getDay()], bookingType);
    if (!shift) return false;
    const shiftStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, shift.openMinutes);
    const shiftEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, shift.closeMinutes);
    if (new Date(Math.max(start.getTime(), day.getTime())) < shiftStart || new Date(Math.min(end.getTime(), nextDay.getTime())) > shiftEnd) return false;
    day = nextDay;
  }
  return true;
}

module.exports = {
  WEEK_DAYS,
  AvailabilityError,
  availabilityTables,
  validateShift,
  loadAvailability,
  weeklyForDisplay,
  workingHours,
  availabilityCoversBlock
};
