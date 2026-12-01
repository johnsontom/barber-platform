"use strict";

/** @file Development utility: migrate booking. */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");
(async () => {
  let connection;
  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "barber_platform"
    });
    const [[before]] = await connection.execute("SELECT COUNT(*) AS count FROM appointments");
    const [passwordsBefore] = await connection.execute("SELECT id, full_name, email, password_hash, role, approval_status FROM users ORDER BY id");
    for (const file of ["001_messages.sql", "002_booking_quotes.sql", "003_barber_availability.sql", "004_password_resets.sql", "005_email_verification.sql", "006_salon_home_service.sql", "007_community_forum.sql", "008_home_availability.sql", "009_platform_payments.sql", "010_chatguard.sql", "011_barber_services_email.sql", "012_service_categories.sql", "013_live_notifications.sql", "014_favourite_salons.sql"]) {
      const sql = fs.readFileSync(path.join(__dirname, "../database/migrations", file), "utf8");
      for (const statement of sql.split(/;\s*(?:\r?\n|$)/).filter(value => value.trim())) {
        await connection.query(statement);
      }
    }
    const [[after]] = await connection.execute("SELECT COUNT(*) AS count FROM appointments");
    if (before.count !== after.count) throw new Error("Appointment count changed during migration; inspect concurrent writes.");
    const [passwordsAfter] = await connection.execute("SELECT id, full_name, email, password_hash, role, approval_status FROM users ORDER BY id");
    if (JSON.stringify(passwordsBefore) !== JSON.stringify(passwordsAfter)) throw new Error("Accounts changed during migration; inspect concurrent writes.");
    console.log(`Booking, availability, home visits, messaging, account, forum, platform-fee, ChatGuard, barber-service/email and business-category and live-notification migrations applied. Existing appointments: ${after.count}; accounts and passwords preserved.`);
  } catch (error) {
    console.error("Booking migration failed:", error.code || error.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end();
  }
})();
