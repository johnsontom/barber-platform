"use strict";

// This helper receives credentials on stdin from the masked PowerShell prompt.
// Credentials never appear in command arguments, messages or shell history.
/** @file Development utility: configure gmail. */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const dotenv = require("dotenv");
const {
  createResetMailer
} = require("../services/email/mail-service");
(async () => {
  try {
    const input = JSON.parse(fs.readFileSync(0, "utf8").replace(/^\uFEFF/, ""));
    const sender = typeof input.sender === "string" ? input.sender.trim().toLowerCase() : "";
    const password = typeof input.password === "string" ? input.password.replace(/\s/g, "") : "";
    if (sender.length > 190 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(sender)) throw Object.assign(new Error(), {
      code: "INVALID_SENDER"
    });
    if (!/^[a-z0-9]{16}$/i.test(password)) throw Object.assign(new Error(), {
      code: "INVALID_APP_PASSWORD"
    });
    const file = path.join(__dirname, "../.env"),
      original = fs.readFileSync(file, "utf8"),
      env = dotenv.parse(original);
    const settings = {
      APP_BASE_URL: env.APP_BASE_URL || `http://localhost:${env.PORT || 3000}`,
      SMTP_HOST: "smtp.gmail.com",
      SMTP_PORT: "587",
      SMTP_SECURE: "false",
      SMTP_REQUIRE_TLS: "true",
      SMTP_USER: sender,
      SMTP_PASSWORD: password,
      MAIL_FROM: `Barber Finder <${sender}>`
    };
    const mailer = createResetMailer({
      env: {
        ...env,
        ...settings
      }
    });
    if (!mailer.available) throw Object.assign(new Error(), {
      code: "INVALID_EMAIL_SETTINGS"
    });
    await mailer.verifyConnection();
    // Preserve any unrelated settings and reject a concurrent edit to the file.
    if (fs.readFileSync(file, "utf8") !== original) throw Object.assign(new Error(), {
      code: "ENV_CHANGED_RETRY"
    });
    const newline = original.includes("\r\n") ? "\r\n" : "\n";
    let updated = original;
    for (const [key, value] of Object.entries(settings)) {
      const line = `${key}=${JSON.stringify(value)}`;
      const pattern = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${key}[ \\t]*=[^\\r\\n]*`, "gm");
      updated = pattern.test(updated) ? updated.replace(pattern, () => line) : updated + (updated.endsWith("\n") ? "" : newline) + line + newline;
    }
    const temporary = file + ".config." + crypto.randomBytes(8).toString("hex") + ".tmp";
    try {
      fs.writeFileSync(temporary, updated, {
        encoding: "utf8",
        mode: 0o600,
        flag: "wx"
      });
      fs.renameSync(temporary, file);
    } finally {
      if (fs.existsSync(temporary)) fs.rmSync(temporary);
    }
    console.log(`Gmail configured for ${sender}. SMTP authentication passed; no email was sent.`);
    console.log("Restart Barber Finder to load the settings. Verification and reset links use " + settings.APP_BASE_URL + ".");
  } catch (error) {
    console.error("Gmail configuration failed:", error.code || "CONFIGURATION_FAILED");
    if (error.code === "EAUTH") console.error("Check the sender address and Google app password. Enable 2-Step Verification before creating an app password.");
    if (error.code === "INVALID_APP_PASSWORD") console.error("Enter the 16-character Google app password, not your regular Google password.");
    console.error("Sender settings were not saved. Existing .env settings were preserved.");
    process.exitCode = 1;
  }
})();
