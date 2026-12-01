"use strict";

/** @file HTTP handlers and route registration for public profiles. */
const express = require("express");
const FavouriteSalonRepository = require("../repositories/favourite-salon-repository");
/** PublicProfiles HTTP controller. Request data stays local to each handler. */
class PublicProfilesController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    requireLogin,
    getPool
  }) {
    this.requireLogin = requireLogin;
    this.getPool = getPool;
    this.favourites = new FavouriteSalonRepository({ getPool });
    this.getSalonsById = this.getSalonsById.bind(this);
    this.getBarbersById = this.getBarbersById.bind(this);
    this.getBarbersByIdReviews = this.getBarbersByIdReviews.bind(this);
    this.postBarbersByIdReviews = this.postBarbersByIdReviews.bind(this);
    this.postSalonsByIdReviews = this.postSalonsByIdReviews.bind(this);
    this.router = express.Router();
    this.registerRoutes();
  }


  /** GET /salons/:id. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.get("/salons/:id", this.getSalonsById);
    this.router.get("/barbers/:id", this.getBarbersById);
    this.router.get("/barbers/:id/reviews", this.requireLogin, this.getBarbersByIdReviews);
    this.router.post("/barbers/:id/reviews", this.requireLogin, this.postBarbersByIdReviews);
    this.router.post("/salons/:id/reviews", this.requireLogin, this.postSalonsByIdReviews);

    // Superseded by routes/appointments.js. Kept disabled so the duplicate
    // POST /booking handler can never compete with the live booking flow.
  }
  async getSalonsById(req, res) {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).send("Invalid salon ID.");
      }
      const db = this.getPool();

      // Load the salon profile.
      const [salons] = await db.execute(`SELECT
         s.id,
         s.name,
         s.address,
         s.city,
         s.description,
         s.cover_image,
         s.owner_id,
         owner.approval_status AS owner_approval_status
       FROM salons s
       LEFT JOIN users owner ON owner.id = s.owner_id
       WHERE s.id = ? AND s.status = 'active'
       LIMIT 1`, [id]);
      if (!salons.length) {
        return res.status(404).send("Salon not found.");
      }
      const salon = salons[0];

      // Load this salon's services.
      const [services] = await db.execute(`SELECT
         id, name, description, price, duration_minutes, image_url
       FROM services
       WHERE salon_id = ?
       ORDER BY name ASC`, [id]);

      // Load individual barber profiles for this salon.
      const [barbers] = await db.execute(`SELECT
         id, salon_id, full_name, speciality, bio, profile_image
       FROM salon_barbers
       WHERE salon_id = ?
       ORDER BY full_name ASC`, [id]);

      // Load the salon's average rating and review count.
      const [ratingStats] = await db.execute(`SELECT
         COALESCE(AVG(rating), 0) AS averageRating,
         COUNT(*) AS reviewCount
       FROM reviews
       WHERE salon_id = ?`, [id]);

      // Load customer reviews.
      const [reviews] = await db.execute(`SELECT
        r.rating,
        r.comment,
        r.created_at,
        COALESCE(u.full_name, 'Customer') AS customer_name
      FROM reviews r
      LEFT JOIN users u ON u.id = r.customer_id
      WHERE r.salon_id = ?
      ORDER BY r.created_at DESC`, [id]);

      // Check whether this customer has already reviewed the salon.
      let myReview = false;
      let isFavourite = false;
      if (req.session.user && req.session.user.role === "customer") {
        const [existingReview] = await db.execute(`SELECT id
         FROM reviews
         WHERE salon_id = ? AND customer_id = ?
         LIMIT 1`, [id, req.session.user.id]);
        myReview = existingReview.length > 0;
        isFavourite = Boolean(await this.favourites.findById({ customer_id: req.session.user.id, salon_id: id }));
      }
      res.render("salon-details", {
        title: salon.name + " | Barber Finder",
        page: "salon",
        user: req.session.user || null,
        salon,
        services,
        barbers,
        averageRating: Number(ratingStats[0].averageRating),
        reviewCount: Number(ratingStats[0].reviewCount),
        // Logged-in user information for the navigation
        currentUser: req.session.user || null,
        // Keep this if the reviews section uses `user`
        user: req.session.user || null,
        reviews,
        myReview,
        isFavourite
      });
    } catch (error) {
      console.error("Public salon profile error:", error);
      res.status(500).send("Unable to load salon details.");
    }
  }


  /** GET /barbers/:id. */
  async getBarbersById(req, res) {
    try {
      const db = this.getPool();
      const barberId = Number(req.params.id);
      if (!Number.isInteger(barberId) || barberId < 1) {
        return res.status(404).send("Barber not found");
      }
      const [barbers] = await db.execute(`SELECT
         b.id,
         b.full_name,
         b.speciality,
         b.bio,
         b.profile_image,
         s.id AS salon_id,
         s.name AS salon_name,
         s.address,
         s.city
       FROM salon_barbers b
       JOIN salons s ON s.id = b.salon_id
       WHERE b.id = ?
         AND s.status = 'active'
       LIMIT 1`, [barberId]);
      if (!barbers.length) {
        return res.status(404).send("Barber not found");
      }
      const [ratingRows] = await db.execute(`SELECT
         COUNT(*) AS review_count,
         COALESCE(AVG(rating), 0) AS average_rating
       FROM barber_reviews
       WHERE barber_id = ?`, [barberId]);
      const [reviews] = await db.execute(`SELECT
         br.id,
         br.customer_id,
         br.rating,
         br.comment,
         br.created_at,
         u.full_name AS customer_name
       FROM barber_reviews br
       JOIN users u ON u.id = br.customer_id
       WHERE br.barber_id = ?
       ORDER BY br.created_at DESC`, [barberId]);
      const customerId = req.session.user?.id ?? null;
      const myReview = customerId ? reviews.find(review => Number(review.customer_id) === Number(customerId)) || null : null;
      res.render("barber-profile", {
        title: `${barbers[0].full_name} | Barber Profile`,
        barber: barbers[0],
        averageRating: Number(ratingRows[0].average_rating),
        reviewCount: Number(ratingRows[0].review_count),
        reviews,
        myReview
      });
    } catch (error) {
      console.error("Barber profile error:", error);
      res.status(500).send("Unable to load barber profile.");
    }
  }


  /** GET /barbers/:id/reviews. */
  async getBarbersByIdReviews(req, res) {
    try {
      const db = this.getPool();
      const barberId = Number(req.params.id);
      if (!Number.isInteger(barberId) || barberId < 1) {
        return res.status(404).send("Barber not found.");
      }
      const [rows] = await db.execute(`SELECT
         b.id,
         b.full_name,
         b.speciality,
         b.profile_image,
         b.salon_id,
         s.name AS salon_name
       FROM salon_barbers b
       JOIN salons s ON s.id = b.salon_id
       WHERE b.id = ?
         AND s.status = 'active'
       LIMIT 1`, [barberId]);
      if (!rows.length) {
        return res.status(404).send("Barber not found.");
      }
      return res.render("barber-review", {
        title: `Rate ${rows[0].full_name}`,
        barber: rows[0],
        error: null
      });
    } catch (error) {
      console.error("Rate barber page error:", error);
      return res.status(500).send("Unable to load barber rating page.");
    }
  }


  /** POST /barbers/:id/reviews. */
  async postBarbersByIdReviews(req, res) {
    const db = this.getPool();
    try {
      const barberId = Number(req.params.id);
      const rating = Number(req.body.rating);
      const comment = (req.body.comment || "").trim();

      // Validate the submitted data
      if (!Number.isInteger(barberId) || barberId < 1) {
        return res.status(404).send("Barber not found");
      }
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).send("Please select a rating from 1 to 5.");
      }

      // Confirm the barber exists and belongs to an active salon
      const [barbers] = await db.execute(`SELECT b.id
       FROM salon_barbers b
       JOIN salons s ON s.id = b.salon_id
       WHERE b.id = ?
         AND s.status = 'active'
       LIMIT 1`, [barberId]);
      if (barbers.length === 0) {
        return res.status(404).send("Barber not found");
      }

      // Find the logged-in user's ID.
      // Adjust this line if your session stores the user ID differently.
      const customerId = req.session.user.id;
      await db.execute(`INSERT INTO barber_reviews
         (barber_id, customer_id, rating, comment)
       VALUES (?, ?, ?, ?)`, [barberId, customerId, rating, comment || null]);
      return res.redirect(`/barbers/${barberId}`);
    } catch (error) {
      console.error("Error submitting barber review:", error);
      if (error.code === "ER_DUP_ENTRY") {
        return res.status(409).send("You have already reviewed this barber.");
      }
      return res.status(500).send("Could not submit your review. Please try again.");
    }
  }


  /** POST /salons/:id/reviews. */
  async postSalonsByIdReviews(req, res) {
    try {
      const db = this.getPool();
      const salonId = Number(req.params.id);
      const rating = Number(req.body.rating);
      const comment = String(req.body.comment || "").trim();
      const customerId = req.session.user.id;
      if (!Number.isInteger(salonId) || salonId < 1) {
        return res.status(400).send("Invalid salon ID.");
      }
      if (req.session.user.role !== "customer") {
        return res.status(403).send("Only customers can rate salons.");
      }
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).send("Please select a rating from 1 to 5.");
      }
      if (comment.length > 2000) {
        return res.status(400).send("Your review must be 2000 characters or fewer.");
      }
      const [salons] = await db.execute(`SELECT id
       FROM salons
       WHERE id = ? AND status = 'active'
       LIMIT 1`, [salonId]);
      if (!salons.length) {
        return res.status(404).send("Salon not found.");
      }
      const [existing] = await db.execute(`SELECT id
       FROM reviews
       WHERE salon_id = ? AND customer_id = ?
       LIMIT 1`, [salonId, customerId]);
      if (existing.length) {
        return res.status(409).send("You have already reviewed this salon.");
      }
      await db.execute(`INSERT INTO reviews
         (customer_id, salon_id, rating, comment)
       VALUES (?, ?, ?, ?)`, [customerId, salonId, rating, comment || null]);
      return res.redirect(`/salons/${salonId}#salon-reviews`);
    } catch (error) {
      console.error("Salon review submission error:", error);
      if (error.code === "ER_DUP_ENTRY") {
        return res.status(409).send("You have already reviewed this salon.");
      }
      return res.status(500).send("Could not submit your review. Please try again.");
    }
  }
}

module.exports = {
  PublicProfilesController
};
