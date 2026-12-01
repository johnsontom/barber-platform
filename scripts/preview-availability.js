"use strict";

// In-memory manager/booking preview. Never connects to the project database.
/** @file Development utility: preview availability. */
process.env.TZ = "Europe/London";
const express = require("express");
const path = require("path");
const createAvailabilityRouter = require("../routes/barber-availability");
const createAppointmentRouter = require("../routes/appointments");
const {
  bookingDatabase,
  session
} = require("../test/fixtures");
const app = express(),
  db = bookingDatabase(),
  owner = session(9, "barber"),
  customer = session();
owner.user.fullName = "Demo Manager";
owner.user.approvalStatus = "approved";
app.set("view engine", "pug");
app.set("views", path.join(__dirname, "../views"));
app.use(express.urlencoded({
  extended: true
}));
app.use(express.static(path.join(__dirname, "../public")));
app.use((req, res, next) => {
  req.session = req.path.startsWith("/booking") ? customer : owner;
  next();
});
const guard = (req, res, next) => next();
app.get("/dashboard", (req, res) => res.render("dashboard", {
  title: "Manager preview",
  user: owner.user
}));
app.use(createAvailabilityRouter({
  getPool: () => db,
  requireBarber: guard
}));
app.use(createAppointmentRouter({
  getPool: () => db,
  requireLogin: guard,
  requireBarber: guard
}));
app.listen(3012, "127.0.0.1", () => console.log("Synthetic availability preview: http://127.0.0.1:3012/salons/availability"));
