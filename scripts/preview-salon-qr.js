"use strict";

// Loopback-only visual fixtures using the real QR routes. No database or accounts.
/** @file Development utility: preview salon qr. */
const express = require("express");
const path = require("path");
const createSalonQrRouter = require("../routes/salon-qr");
const {
  ownedSalonQrCodes
} = require("../services/salons/salon-qr-service");
const app = express();
const env = {
  APP_BASE_URL: "https://barber-finder.example"
};
const user = {
  id: 9,
  role: "barber",
  approvalStatus: "approved",
  fullName: "Salon manager"
};
const salons = [{
  id: 12,
  name: "The Gentleman's Chair",
  city: "London",
  address: "18 High Street",
  owner_id: 9,
  status: "active",
  category_enabled: 1,
  category_name: "Barbers",
  galleryImages: []
}];
const db = {
  async execute(sql, values) {
    return [salons.filter(salon => values.length === 2 ? salon.id === values[0] && salon.owner_id === values[1] : salon.owner_id === values[0])];
  }
};
app.set("view engine", "pug");
app.set("views", path.join(__dirname, "../views"));
app.use(express.static(path.join(__dirname, "../public")));
app.use((req, res, next) => {
  req.session = {
    user
  };
  next();
});
app.get(["/", "/dashboard"], async (req, res) => {
  res.render("dashboard", {
    user,
    salonQrCodes: await ownedSalonQrCodes(db, user.id, req, env)
  });
});
app.get("/salons/manage", async (req, res) => {
  res.render("manage-salons", {
    salons: await ownedSalonQrCodes(db, user.id, req, env),
    created: false
  });
});
app.use(createSalonQrRouter({
  getPool: () => db,
  requireBarber: (req, res, next) => next(),
  env
}));
app.listen(3403, "127.0.0.1", () => console.log("Read-only salon QR preview: http://127.0.0.1:3403/dashboard#salon-qr-codes"));
