"use strict";

const https = require("node:https");

// Select a network family only for server-side Google calls. Keep other app
// traffic and deployments that use automatic address selection unchanged.
function createGoogleFetch({
  ipFamily = process.env.GOOGLE_MAPS_IP_FAMILY || "auto",
  requestImpl = https.request,
  fetchImpl = global.fetch
} = {}) {
  if (ipFamily === "auto") return fetchImpl;
  if (!["4", "6"].includes(String(ipFamily))) throw new Error("Invalid Google IP family configuration.");
  const family = Number(ipFamily);
  return (url, options = {}) => new Promise((resolve, reject) => {
    const target = new URL(url);
    if (target.protocol !== "https:" || !["maps.googleapis.com", "routes.googleapis.com"].includes(target.hostname)) {
      reject(new Error("Invalid Google endpoint."));
      return;
    }
    const request = requestImpl(target, {
      family,
      method: options.method || "GET",
      headers: options.headers,
      signal: options.signal || AbortSignal.timeout(8000)
    }, response => {
      const chunks = [];
      let size = 0;
      response.on("data", chunk => {
        size += chunk.length;
        if (size > 1048576) {
          request.destroy(new Error("Google response exceeded the size limit."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        resolve({
          ok: response.statusCode >= 200 && response.statusCode < 300,
          status: response.statusCode,
          json: async () => JSON.parse(body)
        });
      });
    });
    request.on("error", reject);
    request.end(options.body);
  });
}

module.exports = {
  createGoogleFetch
};
