"use strict";

/** @file Development utility: check email. */
const path = require("node:path");
require("dotenv").config({
  path: path.join(__dirname, "../.env")
});
const {
  createResetMailer
} = require("../services/email/mail-service");
(async () => {
  const mailer = createResetMailer();
  if (!mailer.available) {
    const missing = ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "MAIL_FROM"].filter(key => !process.env[key]);
    console.error(missing.length ? `Email is not configured. Missing: ${missing.join(", ")}.` : "Check the SMTP settings and APP_BASE_URL in .env.");
    process.exitCode = 1;
    return;
  }
  try {
    await mailer.verifyConnection();
    console.log("SMTP connection and sender authentication passed. No email was sent.");
  } catch (error) {
    console.error("Email connection check failed:", error.code || "CONNECTION_FAILED");
    if (error.code === "EAUTH") console.error("Check the Gmail sender and its Google app password; use an app password, not the regular Google password.");
    process.exitCode = 1;
  }
})();
