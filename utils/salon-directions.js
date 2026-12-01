"use strict";

/** @file Maps links for eligible confirmed salon visits. */
function salonDirections(appointment) {
  if (appointment.status !== "confirmed" || appointment.homeVisit || appointment.booking_type === "home") return null;
  const address = typeof appointment.salon_address === "string" ? appointment.salon_address.trim() : "";
  const city = typeof appointment.salon_city === "string" ? appointment.salon_city.trim() : "";
  if (!address) return null;
  const destination = [address, city].filter(Boolean).join(", ");
  const google = new URL("https://www.google.com/maps/dir/");
  google.searchParams.set("api", "1");
  google.searchParams.set("destination", destination);
  const apple = new URL("https://maps.apple.com/");
  apple.searchParams.set("daddr", destination);
  // Omit the origin: Maps uses the device's current location when available
  // and lets the customer enter a starting point if location is unavailable.
  return {
    google: google.href,
    apple: apple.href
  };
}

module.exports = {
  salonDirections
};
