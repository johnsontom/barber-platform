"use strict";

/** @file Appointment dates, staff eligibility, slots, overlap checks, and booking references. */
const SLOT_INTERVAL_MINUTES = 30;
const BOOKABLE_STATUSES = ["pending", "confirmed", "awaiting_payment"];
const {
  loadAvailability,
  workingHours,
  availabilityCoversBlock
} = require("../availability/availability-service");
const {
  HOME_SETUP_MINUTES
} = require("./home-visit-service");
const {
  loadBarberServices,
  barberOffersService
} = require("../salons/barber-service");

// The booking diary is open every day the salon trades. Weekdays close later
// than Saturday, and Sunday is a shorter day. Times are local wall-clock times
// because the appointments table stores DATETIME values without a timezone.
const OPENING_HOURS = {
  0: {
    open: "10:00",
    close: "16:00"
  },
  1: {
    open: "09:00",
    close: "19:00"
  },
  2: {
    open: "09:00",
    close: "19:00"
  },
  3: {
    open: "09:00",
    close: "19:00"
  },
  4: {
    open: "09:00",
    close: "19:00"
  },
  5: {
    open: "09:00",
    close: "19:00"
  },
  6: {
    open: "09:00",
    close: "18:00"
  }
};
const OPENING_HOURS_LABEL = "Mon-Fri 9am-7pm · Sat 9am-6pm · Sun 10am-4pm";
function pad(value) {
  return String(value).padStart(2, "0");
}
function formatDateOnly(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function toDateTimeLocal(date) {
  return `${formatDateOnly(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function toMysqlDateTime(date) {
  return `${formatDateOnly(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
function parseDateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}
function parseDateTimeLocal(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return null;
  }
  const [datePart, timePart] = value.split("T");
  const date = parseDateOnly(datePart);
  if (!date) {
    return null;
  }
  const [hour, minute] = timePart.split(":").map(Number);
  if (hour > 23 || minute > 59) {
    return null;
  }
  date.setHours(hour, minute, 0, 0);
  if (date.getHours() !== hour || date.getMinutes() !== minute) return null;
  return date;
}
function asDate(value) {
  if (value instanceof Date) {
    return value;
  }
  return new Date(String(value).replace(" ", "T"));
}
function timeToMinutes(value) {
  const [hour, minute] = String(value).split(":").map(Number);
  return hour * 60 + minute;
}
function openingHoursForDate(date) {
  const hours = OPENING_HOURS[date.getDay()];
  return {
    open: hours.open,
    close: hours.close,
    openMinutes: timeToMinutes(hours.open),
    closeMinutes: timeToMinutes(hours.close)
  };
}
function dayBounds(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return {
    start,
    end
  };
}
function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}
function overlaps(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}
function positiveInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}
async function loadBookingContext(connection, {
  salonId,
  serviceId,
  barberId
}) {
  const [salonRows] = await connection.execute(`SELECT s.id, s.name, s.address, s.city, s.description, s.status, s.home_service_settings,
            s.category_slug, c.name AS category_name, c.staff_singular, c.staff_plural
     FROM salons s JOIN service_categories c ON c.slug = s.category_slug
     WHERE s.id = ? AND s.status = 'active' AND c.enabled = 1
     LIMIT 1`, [salonId]);
  if (!salonRows.length) {
    return null;
  }
  const salon = salonRows[0];
  const [services] = await connection.execute(`SELECT id, salon_id, name, description, price, duration_minutes
     FROM services
     WHERE salon_id = ?
     ORDER BY name ASC`, [salonId]);
  const [barbers] = await connection.execute(`SELECT id, salon_id, full_name, speciality, bio, profile_image
     FROM salon_barbers
     WHERE salon_id = ?
     ORDER BY full_name ASC`, [salonId]);
  const assignments = await loadBarberServices(connection, salonId);
  const team = barbers.map(barber => ({
    ...barber,
    serviceIds: assignments.filter(row => Number(row.barber_id) === Number(barber.id)).map(row => Number(row.service_id))
  }));
  const selectedService = serviceId ? services.find(item => Number(item.id) === Number(serviceId)) || null : services.length === 1 ? services[0] : null;
  const eligibleBarbers = selectedService ? team.filter(barber => barber.serviceIds.includes(Number(selectedService.id))) : [];
  const selectedBarber = barberId ? eligibleBarbers.find(item => Number(item.id) === Number(barberId)) || null : null;
  return {
    salon,
    staff_singular: salon.staff_singular || "Barber",
    staff_plural: salon.staff_plural || "Barbers",
    services,
    barbers: eligibleBarbers,
    barberOptions: team,
    selectedService,
    selectedBarber
  };
}
async function getAvailableSlots(connection, {
  salonId,
  serviceId,
  barberId,
  dateValue,
  appointmentValue = null,
  proposedSchedule = null,
  bookingType = proposedSchedule ? "home" : "salon",
  now = new Date()
}) {
  const date = parseDateOnly(dateValue);
  if (!date) {
    return {
      date: null,
      slots: [],
      duration: null,
      hours: null
    };
  }
  const [serviceRows] = await connection.execute(`SELECT sv.id, sv.duration_minutes
     FROM services sv
     JOIN salons s ON s.id = sv.salon_id
     JOIN service_categories c ON c.slug = s.category_slug
     WHERE sv.id = ? AND sv.salon_id = ? AND s.status = 'active' AND c.enabled = 1
     LIMIT 1`, [serviceId, salonId]);
  if (!serviceRows.length) {
    return {
      date,
      slots: [],
      duration: null,
      hours: null
    };
  }
  const [barberRows] = await connection.execute(`SELECT id
     FROM salon_barbers
     WHERE id = ? AND salon_id = ?
     LIMIT 1`, [barberId, salonId]);
  if (!barberRows.length) {
    return {
      date,
      slots: [],
      duration: null,
      hours: null
    };
  }
  if (!(await barberOffersService(connection, {
    salonId,
    barberId,
    serviceId
  }))) {
    return {
      date,
      slots: [],
      duration: null,
      hours: null
    };
  }
  const duration = Number(serviceRows[0].duration_minutes);
  if (!Number.isInteger(duration) || duration < 1 || duration > 1440) {
    return {
      date,
      slots: [],
      duration: null,
      hours: null
    };
  }
  const hours = openingHoursForDate(date);
  const rota = await loadAvailability(connection, barberId, bookingType);
  const shift = workingHours(rota, dateValue, date.getDay(), hours, bookingType);
  const {
    start: dayStart,
    end: dayEnd
  } = dayBounds(date);
  const opening = addMinutes(dayStart, hours.openMinutes);
  const closing = addMinutes(dayStart, hours.closeMinutes);
  const maxDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 84);
  if (date > maxDate) return {
    date,
    slots: [],
    duration,
    hours
  };
  const placeholders = BOOKABLE_STATUSES.map(() => "?").join(", ");
  const queryStart = proposedSchedule?.reservedStart < dayStart ? proposedSchedule.reservedStart : dayStart;
  const latestTreatmentEnd = bookingType === "home" ? addMinutes(dayEnd, duration + HOME_SETUP_MINUTES - SLOT_INTERVAL_MINUTES) : dayEnd;
  const queryEnd = new Date(Math.max(dayEnd.getTime(), latestTreatmentEnd.getTime(), proposedSchedule?.reservedEnd?.getTime() || 0));
  const [bookings] = await connection.execute(`SELECT
       a.barber_id,
       a.appointment_at,
       COALESCE(q.service_duration_minutes, sv.duration_minutes) AS duration_minutes,
       q.reserved_start,
       q.reserved_end
     FROM appointments a
     JOIN services sv ON sv.id = a.service_id
     LEFT JOIN appointment_quotes q ON q.appointment_id = a.id
     LEFT JOIN booking_payments bp ON bp.appointment_id = a.id
     WHERE a.salon_id = ?
       AND a.status IN (${placeholders})
       AND (a.status != 'awaiting_payment' OR bp.hold_expires_at > UTC_TIMESTAMP())
       AND COALESCE(q.reserved_start, a.appointment_at) < ?
       AND COALESCE(q.reserved_end, DATE_ADD(
         a.appointment_at,
         INTERVAL sv.duration_minutes MINUTE
       )) > ?`, [salonId, ...BOOKABLE_STATUSES, toMysqlDateTime(queryEnd), toMysqlDateTime(queryStart)]);
  const lastStartMinutes = bookingType === "home" ? 1440 - SLOT_INTERVAL_MINUTES : hours.closeMinutes - duration;
  const slots = [];
  for (let minutes = bookingType === "home" ? 0 : hours.openMinutes; minutes <= lastStartMinutes; minutes += SLOT_INTERVAL_MINUTES) {
    const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(minutes / 60), minutes % 60, 0, 0);
    // Home arrivals include the night hours; omit nonexistent local times when
    // clocks move forward instead of displaying duplicate normalized slots.
    if (start.getHours() !== Math.floor(minutes / 60) || start.getMinutes() !== minutes % 60) continue;
    const end = addMinutes(start, duration + (bookingType === "home" ? HOME_SETUP_MINUTES : 0));
    const value = toDateTimeLocal(start);
    if (appointmentValue && value !== appointmentValue) continue;
    const blockStart = proposedSchedule?.reservedStart || start;
    const blockEnd = proposedSchedule?.reservedEnd || end;
    let available = true;
    let reason = "available";
    if (blockStart <= now) {
      available = false;
      reason = "past";
    } else if (blockEnd <= blockStart || bookingType !== "home" && (blockStart < opening || blockEnd > closing)) {
      available = false;
      reason = "hours";
    } else if (!availabilityCoversBlock(rota, bookingType === "home" ? start : blockStart, bookingType === "home" ? end : blockEnd, OPENING_HOURS, bookingType)) {
      // Home working hours cover arrival, setup and treatment completion.
      // Travel and buffers remain part of the separate overlap reservation.
      available = false;
      reason = "off";
    } else {
      for (const booking of bookings) {
        const bookedBarber = booking.barber_id === null ? null : Number(booking.barber_id);

        // Legacy bookings with no barber still consume a chair, so they block
        // every named barber until the salon assigns them in the owner view.
        if (bookedBarber !== null && bookedBarber !== Number(barberId)) {
          continue;
        }
        const bookedStart = asDate(booking.reserved_start || booking.appointment_at);
        const bookedDuration = Number(booking.duration_minutes);
        if (!Number.isFinite(bookedStart.getTime()) || !Number.isInteger(bookedDuration) || bookedDuration < 1) {
          continue;
        }
        const bookedEnd = booking.reserved_end ? asDate(booking.reserved_end) : addMinutes(bookedStart, bookedDuration);
        if (overlaps(blockStart, blockEnd, bookedStart, bookedEnd)) {
          available = false;
          reason = "booked";
          break;
        }
      }
    }
    slots.push({
      time: `${pad(start.getHours())}:${pad(start.getMinutes())}`,
      value,
      available,
      reason
    });
  }
  return {
    date,
    slots,
    duration,
    hours,
    shift
  };
}
function findSlot(slots, value) {
  return slots.find(slot => slot.value === value) || null;
}
function statusLabel(status) {
  return String(status || "").replace(/_/g, " ").replace(/\b\w/g, character => character.toUpperCase());
}
function statusClass(status) {
  return `status-${String(status || "pending").toLowerCase()}`;
}
function bookingReference(id) {
  return `BP-${String(id).padStart(4, "0")}`;
}
function parseBookingReference(value) {
  if (typeof value !== "string" || value.length > 40) return null;
  const match = /^(?:BP[-\s]*|BOOKING\s*#?\s*|#)?(\d+)$/i.exec(value.trim());
  if (!match) return null;
  const id = positiveInteger(match[1]);
  return id && id <= 4294967295 ? id : null;
}

module.exports = {
  SLOT_INTERVAL_MINUTES,
  BOOKABLE_STATUSES,
  OPENING_HOURS,
  OPENING_HOURS_LABEL,
  pad,
  formatDateOnly,
  toDateTimeLocal,
  toMysqlDateTime,
  parseDateOnly,
  parseDateTimeLocal,
  asDate,
  openingHoursForDate,
  addMinutes,
  overlaps,
  positiveInteger,
  loadBookingContext,
  getAvailableSlots,
  findSlot,
  statusLabel,
  statusClass,
  bookingReference,
  parseBookingReference
};
