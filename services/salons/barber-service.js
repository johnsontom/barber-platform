"use strict";

/** @file Staff contact validation and treatment-assignment eligibility. */
const {
  BookingError
} = require("../bookings/home-visit-service");
function barberEmail(value) {
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new BookingError("Enter a valid barber email address.");
  const email = value.trim().toLowerCase();
  if (!email) return null;
  if (email.length > 190 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(email)) {
    throw new BookingError("Enter a valid barber email address.");
  }
  return email;
}
function serviceIds(value) {
  const values = value == null ? [] : Array.isArray(value) ? value : [value];
  if (values.length > 500 || values.some(id => typeof id !== "string" || !/^\d+$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) < 1 || Number(id) > 4294967295)) {
    throw new BookingError("Choose valid services from this salon's menu.");
  }
  return [...new Set(values.map(Number))];
}
async function loadBarberServices(db, salonId) {
  const [rows] = await db.execute(`SELECT bs.barber_id, bs.service_id
    FROM salon_barber_services bs
    JOIN salon_barbers b ON b.id = bs.barber_id AND b.salon_id = bs.salon_id
    JOIN services sv ON sv.id = bs.service_id AND sv.salon_id = bs.salon_id
    WHERE bs.salon_id = ? ORDER BY bs.barber_id, bs.service_id`, [salonId]);
  return rows;
}
async function barberOffersService(db, {
  salonId,
  barberId,
  serviceId
}) {
  const [rows] = await db.execute(`SELECT bs.barber_id FROM salon_barber_services bs
    JOIN salon_barbers b ON b.id = bs.barber_id AND b.salon_id = bs.salon_id
    JOIN services sv ON sv.id = bs.service_id AND sv.salon_id = bs.salon_id
    WHERE bs.salon_id = ? AND bs.barber_id = ? AND bs.service_id = ? LIMIT 1`, [salonId, barberId, serviceId]);
  return rows.length > 0;
}

module.exports = {
  barberEmail,
  serviceIds,
  loadBarberServices,
  barberOffersService
};
