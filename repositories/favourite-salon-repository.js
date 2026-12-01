"use strict";

const EntityRepository = require("./entity-repository");
const FavouriteSalon = require("../models/salons/favourite-salon");

/** Read and write FavouriteSalon entities without depending on HTTP requests. */
class FavouriteSalonRepository extends EntityRepository {
  constructor({ getPool }) {
    super({ getPool, Model: FavouriteSalon });
  }

  /** Return only this customer's favourites whose salon and category are public. */
  async listForCustomer(customerId) {
    return this.select(
      `SELECT f.customer_id, f.salon_id, f.created_at,
              s.name AS salon_name, s.city, s.description, s.cover_image,
              c.name AS category_name
       FROM favourite_salons f
       JOIN salons s ON s.id = f.salon_id
       JOIN service_categories c ON c.slug = s.category_slug
       WHERE f.customer_id = ? AND s.status = 'active' AND c.enabled = 1
       ORDER BY f.created_at DESC, f.salon_id DESC`, [customerId]);
  }

  /** Save once, even on a double click, and never save an unavailable listing. */
  async save(favourite) {
    await this.getPool().execute(
      `INSERT INTO favourite_salons (customer_id, salon_id)
       SELECT ?, s.id
       FROM salons s
       JOIN service_categories c ON c.slug = s.category_slug
       WHERE s.id = ? AND s.status = 'active' AND c.enabled = 1
       ON DUPLICATE KEY UPDATE salon_id = favourite_salons.salon_id`,
      [favourite.customer_id, favourite.salon_id]);

    // Check availability again so a listing disabled during the request is hidden.
    const rows = await this.select(
      `SELECT f.customer_id, f.salon_id, f.created_at
       FROM favourite_salons f
       JOIN salons s ON s.id = f.salon_id
       JOIN service_categories c ON c.slug = s.category_slug
       WHERE f.customer_id = ? AND f.salon_id = ?
         AND s.status = 'active' AND c.enabled = 1
       LIMIT 1`, [favourite.customer_id, favourite.salon_id]);
    return rows[0] || null;
  }

  /** The customer ID in the WHERE clause prevents deleting another user's row. */
  async remove(favourite) {
    await this.getPool().execute(
      "DELETE FROM favourite_salons WHERE customer_id = ? AND salon_id = ?",
      [favourite.customer_id, favourite.salon_id]);
  }
}

module.exports = FavouriteSalonRepository;
