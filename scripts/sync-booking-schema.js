"use strict";

// Maintainer utility: keep the fresh-install schema in sync with the additive migration.
/** @file Development utility: sync booking schema. */
const fs = require("fs");
const path = require("path");
const schemaPath = path.join(__dirname, "../database/schema.sql");
const schema = fs.readFileSync(schemaPath, "utf8");
if (!schema.includes("CREATE TABLE IF NOT EXISTS appointment_quotes")) {
  fs.appendFileSync(schemaPath, "\n-- Immutable booking quotes and travel reservations\n" + fs.readFileSync(path.join(__dirname, "../database/migrations/002_booking_quotes.sql"), "utf8"));
}
if (!schema.includes("CREATE TABLE IF NOT EXISTS forum_posts")) {
  fs.appendFileSync(schemaPath, "\n" + fs.readFileSync(path.join(__dirname, "../database/migrations/007_community_forum.sql"), "utf8"));
}
