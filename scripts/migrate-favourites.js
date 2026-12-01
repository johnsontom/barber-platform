"use strict";

// Apply only this example's additive table migration to the configured database.
require("dotenv").config();
const fs = require("node:fs");
const path = require("node:path");
const mysql = require("mysql2/promise");

(async () => {
  let connection;
  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "127.0.0.1", port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root", password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "barber_platform"
    });
    await connection.query(fs.readFileSync(path.join(__dirname, "../database/migrations/014_favourite_salons.sql"), "utf8"));
    console.log("Favourite salon table is ready. Existing accounts, salons and bookings were preserved.");
  } catch (error) {
    console.error("Favourite salon migration failed:", error.code || error.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end();
  }
})();
