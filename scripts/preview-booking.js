"use strict";

// Isolated UI preview. Synthetic appointments and routing only; never opens the real DB.
/** @file Development utility: preview booking. */
process.env.TZ = "Europe/London";
const express = require("express");
const path = require("path");
const createRouter = require("../routes/appointments");
const {
  homeConfig
} = require("../services/bookings/home-visit-service");
const {
  bookingDatabase,
  session,
  routing
} = require("../test/fixtures");
const app = express(),
  db = bookingDatabase(),
  userSession = session();
app.set("view engine", "pug");
app.set("views", path.join(__dirname, "../views"));
app.use(express.urlencoded({
  extended: true
}));
app.use(express.json());
app.use(express.static(path.join(__dirname, "../public")));
app.use((req, res, next) => {
  req.session = userSession;
  next();
});
const configForSalon = salon => homeConfig(salon, {
  HOME_SERVICE_ENABLED: "true"
});
const guard = (req, res, next) => next();
app.use(createRouter({
  getPool: () => db,
  requireLogin: guard,
  requireBarber: guard,
  routing: routing(),
  configForSalon
}));
app.listen(3011, "127.0.0.1", () => console.log("Synthetic booking preview: http://127.0.0.1:3011/booking?salon_id=1&service_id=2&barber_id=3&booking_type=home"));
