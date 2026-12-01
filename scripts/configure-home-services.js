"use strict";

/** @file Development utility: configure home services. */
const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");
function configureHomeServices(envPath) {
  let text = fs.readFileSync(envPath, "utf8");
  const env = dotenv.parse(text);
  const settings = JSON.parse(env.HOME_SERVICE_SALONS_JSON || "{}");
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("Existing salon settings must be a JSON object.");
  }
  // Preserve any existing prices, coverage, buffers and explicit opt-outs.
  // Origins now come from each salon record, including records created later.
  for (const [id, value] of Object.entries(settings)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Existing salon settings are invalid.");
    delete value.origin;
    delete value.originVerified;
    if (value.enabled === true) delete value.enabled;
    if (!Object.keys(value).length) delete settings[id];
  }
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  function set(name, value) {
    const pattern = new RegExp(`^[ \\t]*${name}=[^\\r\\n]*`, "gm");
    if (pattern.test(text)) text = text.replace(pattern, `${name}=${value}`);else text += (text.endsWith("\n") ? "" : newline) + `${name}=${value}` + newline;
  }
  set("HOME_SERVICE_ENABLED", "true");
  set("HOME_SERVICE_SALONS_JSON", "'" + JSON.stringify(settings).replace(/'/g, "\\u0027") + "'");
  fs.writeFileSync(envPath, text);
}
if (require.main === module) {
  try {
    configureHomeServices(path.join(__dirname, "../.env"));
    console.log("Home visits enabled for all active existing and future salons using their saved addresses. Restart the app to apply.");
  } catch {
    console.error("Could not update home-service configuration. Check the existing .env salon settings JSON.");
    process.exitCode = 1;
  }
}

module.exports = {
  configureHomeServices
};
