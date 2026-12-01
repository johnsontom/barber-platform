"use strict";

/** @file Development utility: smoke booking. */
const assert = require("assert/strict");
const base = process.argv[2] || "http://127.0.0.1:3000";
(async () => {
  for (const route of ["/", "/login", "/about", "/forum", "/forum/new", "/booking", "/appointments", "/salons/home-service"]) {
    const response = await fetch(new URL(route, base), {
      redirect: "manual",
      signal: AbortSignal.timeout(10000)
    });
    if (["/forum/new", "/booking", "/appointments", "/salons/home-service"].includes(route)) {
      assert.equal(response.status, 302, route);
      assert.equal(response.headers.get("location"), "/login");
    } else assert.equal(response.status, 200, route);
    console.log(`${route}: ${response.status}`);
  }
})().catch(error => {
  console.error("Smoke check failed:", error.message);
  process.exitCode = 1;
});
