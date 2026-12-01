"use strict";

/** @file Development utility: inspect booking schema. */
require("dotenv").config();
const mysql = require("mysql2/promise");
(async () => {
  let connection;
  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST || "localhost",
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || "root",
      password: process.env.DB_PASSWORD || "",
      database: process.env.DB_NAME || "barber_platform",
      connectTimeout: 3000
    });
    const [columns] = await connection.execute(`SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE
      FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME IN ('appointments', 'appointment_quotes', 'services', 'salons', 'salon_barbers')
      ORDER BY TABLE_NAME, ORDINAL_POSITION`);
    console.log(JSON.stringify(columns, null, 2));
  } catch (error) {
    console.error("Database inspection unavailable:", error.code);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end();
  }
})();
