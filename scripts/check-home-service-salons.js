"use strict";

/** @file Development utility: check home service salons. */
require("dotenv").config();
const mysql = require("mysql2/promise");
const {
  homeConfig,
  requireHomeConfig,
  BookingError
} = require("../services/bookings/home-visit-service");
const {
  createGoogleRouting
} = require("../services/location/google-routing-service");
(async () => {
  let connection;
  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "barber_platform",
      connectTimeout: 5000
    });
    const [salons] = await connection.execute("SELECT id, name, address, city, status, home_service_settings FROM salons WHERE status = 'active' ORDER BY id");
    const google = createGoogleRouting();
    for (const salon of salons) {
      try {
        const config = homeConfig(salon);
        if (!config.enabled) {
          console.log(JSON.stringify({
            salon: salon.name,
            status: "Home visits disabled"
          }));
          continue;
        }
        requireHomeConfig(config);
        await google.resolveOrigin(config.origin);
        console.log(JSON.stringify({
          salon: salon.name,
          status: "Departure address verified by Google"
        }));
      } catch (error) {
        process.exitCode = 1;
        console.log(JSON.stringify({
          salon: salon.name,
          status: "Needs attention",
          reason: error instanceof BookingError ? error.message : "Address check unavailable"
        }));
      }
    }
    if (!salons.length) console.log("No active salons to check.");
  } catch (error) {
    console.error("Salon address check unavailable:", error.code || "configuration_error");
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end();
  }
})();
