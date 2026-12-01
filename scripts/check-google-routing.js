"use strict";

/** @file Development utility: check google routing. */
const https = require("node:https");
const {
  isIP
} = require("node:net");
const path = require("node:path");
const {
  createGoogleFetch
} = require("../services/location/google-http-client");
const {
  createGoogleRouting
} = require("../services/location/google-routing-service");

// Only return known statuses and a validated IP; provider messages can contain secrets.
function summarize(mode, data) {
  const statuses = ["OK", "ZERO_RESULTS", "REQUEST_DENIED", "OVER_QUERY_LIMIT", "OVER_DAILY_LIMIT", "INVALID_REQUEST", "UNKNOWN_ERROR"];
  const result = {
    mode,
    status: statuses.includes(data?.status) ? data.status : "unexpected_response"
  };
  if (data?.status !== "REQUEST_DENIED") return result;
  const detail = typeof data.error_message === "string" ? data.error_message : "";
  const candidate = /Request received from IP address\s+([0-9a-fA-F:.]+)(?=[,\s]|$)/i.exec(detail)?.[1];
  if (candidate && isIP(candidate)) result.outgoingIp = candidate;
  result.reason = /API key.*(?:invalid|not valid)/i.test(detail) ? "invalid_key" : /billing/i.test(detail) ? "billing" : /(?:referer|referrer) restrictions?/i.test(detail) ? "website_restriction" : /IP address|This IP, site or mobile application is not authorized/i.test(detail) ? "ip_restriction" : "api_access_denied";
  return result;
}
function requestFamily(url, family) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      family,
      signal: AbortSignal.timeout(8000)
    }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error("http_error"));
        return;
      }
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => {
        body += chunk;
        if (body.length > 131072) request.destroy(new Error("response_too_large"));
      });
      response.on("error", reject);
      response.on("end", () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error("invalid_response"));
        }
      });
    });
    request.on("error", reject);
  });
}
async function checkGoogleRouting(apiKey) {
  if (!apiKey) return [{
    mode: "configuration",
    status: "missing_server_key"
  }];
  // Public landmark only: never send a customer's address as a diagnostic.
  const params = new URLSearchParams({
    address: "10 Downing Street, London SW1A 2AA",
    components: "country:GB",
    key: apiKey
  });
  const url = `https://maps.googleapis.com/maps/api/geocode/json?${params}`;
  return Promise.all([0, 4, 6].map(async family => {
    const mode = family ? `IPv${family}` : "app-default";
    try {
      let data;
      if (family) data = await requestFamily(url, family);else {
        // Use the same transport and configured IP family as the application.
        const response = await createGoogleFetch()(url, {
          signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) throw new Error("http_error");
        data = await response.json();
      }
      return summarize(mode, data);
    } catch {
      // Never print errors, URLs, response bodies or credentials.
      return {
        mode,
        status: "network_or_response_error"
      };
    }
  }));
}
async function checkHomeFlow(provider = createGoogleRouting()) {
  let phase = "address_lookup";
  try {
    const origin = await provider.geocode("10 Downing Street, London SW1A 2AA");
    phase = "use_my_location";
    const located = await provider.reverseGeocode(origin);
    phase = "located_address_verification";
    await provider.geocode(located.address);
    phase = "road_routes";
    await provider.roundTrip({
      origin,
      destination: {
        latitude: 51.508,
        longitude: -0.128
      },
      arrival: new Date(Date.now() + 86400000),
      serviceDuration: 30
    });
    return {
      mode: "home-flow",
      status: "OK"
    };
  } catch {
    return {
      mode: "home-flow",
      status: "failed",
      phase
    };
  }
}
if (require.main === module) {
  require("dotenv").config({
    path: path.join(__dirname, "..", ".env")
  });
  checkGoogleRouting(process.env.GOOGLE_MAPS_SERVER_KEY).then(async results => {
    for (const result of results) console.log(JSON.stringify(result));
    process.exitCode = results.some(result => result.mode === "app-default" && result.status === "OK") ? 0 : 1;
    if (process.argv.includes("--flow") && !process.exitCode) {
      const flow = await checkHomeFlow();
      console.log(JSON.stringify(flow));
      if (flow.status !== "OK") process.exitCode = 1;
    }
  }).catch(() => {
    console.error("Google diagnostic unavailable.");
    process.exitCode = 1;
  });
}

module.exports = {
  summarize,
  checkGoogleRouting,
  checkHomeFlow
};
