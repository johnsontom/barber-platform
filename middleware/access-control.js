"use strict";

/** Recheck ownership and approval on every protected salon request. */
/** @file Salon-owner approval and salon ownership checks. */
class AccessControl {
  constructor({
    getPool
  }) {
    this.getPool = getPool;
    this.requireBarber = this.requireBarber.bind(this);
    this.requireOwnedSalon = this.requireOwnedSalon.bind(this);
  }

  /** Require a salon owner whose account is still approved in MySQL. */
  async requireBarber(req, res, next) {
    if (!req.session.user) {
      return res.redirect("/login");
    }
    if (req.session.user.role !== "barber") {
      return res.status(403).send("A salon owner account is required.");
    }
    try {
      const db = this.getPool();
      const [rows] = await db.execute(`SELECT approval_status
       FROM users
       WHERE id = ? AND role = 'barber'
       LIMIT 1`, [req.session.user.id]);
      if (!rows.length || rows[0].approval_status !== "approved") {
        return res.status(403).send("Your salon owner application must be approved before you can manage a salon.");
      }
      next();
    } catch (error) {
      console.error("Owner permission check failed:", error);
      res.status(500).send("Unable to verify salon owner access.");
    }
  }

  /** Load the salon only when it belongs to the current owner. */
  async requireOwnedSalon(req, res, next) {
    try {
      const salonId = Number(req.params.id);
      if (!Number.isInteger(salonId) || salonId < 1) {
        return res.status(400).send("Invalid salon ID.");
      }
      const db = this.getPool();
      const [salons] = await db.execute(`SELECT id, cover_image
       FROM salons
       WHERE id = ? AND owner_id = ?
       LIMIT 1`, [salonId, req.session.user.id]);
      if (!salons.length) {
        return res.status(404).send("Salon not found or not assigned to your account.");
      }
      req.ownedSalon = salons[0];
      next();
    } catch (error) {
      console.error("Salon ownership check error:", error);
      res.status(500).send("Unable to verify salon ownership.");
    }
  }
}

module.exports = AccessControl;
