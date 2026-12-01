"use strict";

// Read-only visual fixtures on loopback. No database, credentials or payment calls.
/** @file Development utility: preview platform. */
const express = require("express");
const path = require("path");
const app = express();
app.set("view engine", "pug");
app.set("views", path.join(__dirname, "../views"));
app.use(express.static(path.join(__dirname, "../public")));
const payment = {
  id: 1,
  appointment_id: 1,
  booking_type: "home",
  service_price: "22.00",
  travel_fee: "10.00",
  fee_pence: 200,
  status: "pending",
  appointment_status: "awaiting_payment",
  hold_expires_at: new Date(Date.now() + 35 * 60000).toISOString()
};
app.get("/", (req, res) => res.render("booking-payment", {
  user: {
    role: "customer"
  },
  payment,
  notices: [],
  mode: "test",
  platformToken: "preview-only"
}));
app.get("/admin/payments", (req, res) => res.render("admin-payments", {
  user: {
    role: "admin"
  },
  settings: ["salon", "home"].map(booking_type => ({
    booking_type,
    enabled: 0,
    fee_mode: "fixed",
    fixed_pence: 200,
    percentage_basis_points: 0,
    version: 1
  })),
  summary: {
    collected: 1000,
    refunded: 200,
    pending: 200,
    failed: 200
  },
  rows: [],
  jobs: [],
  page: 1,
  mode: "test",
  ready: false,
  platformToken: "preview-only"
}));
app.listen(3402, "127.0.0.1", () => console.log("Read-only platform preview: http://127.0.0.1:3402"));
