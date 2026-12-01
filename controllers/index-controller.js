"use strict";

/** @file HTTP handlers and route registration for index. */
const {
  categories,
  discoverySelection,
  categoryUrl,
  CategoryError
} = require("../services/salons/category-service");
class IndexController {
  /** Store the data and location services used to load the homepage. */
  constructor({
    getPool,
    geocodeLocation = async () => null,
    calculateDistanceMiles
  }) {
    this.getPool = getPool;
    this.geocodeLocation = geocodeLocation;
    this.calculateDistanceMiles = calculateDistanceMiles;
  }

  /** Render the requested page and its current notices. */
  async show(req, res) {
    try {
      const db = this.getPool();
      res.set("Cache-Control", "no-store");
      const activeCategories = await categories(db, {
        enabledOnly: true
      });
      const selectedCategory = discoverySelection(activeCategories, req.query.category);
      const category = selectedCategory?.slug || "";
      const categoryParams = category ? [category] : [];
      const categoryCondition = category ? " AND s.category_slug = ?" : "";

      // Get the five highest-rated barbers and their latest written review.
      const [topBarbers] = await db.execute(`
        SELECT
          b.id,
          b.full_name,
          b.speciality,
          b.profile_image,
          s.id AS salon_id,
          s.name AS salon_name,
          COUNT(br.id) AS review_count,
          ROUND(AVG(br.rating), 1) AS average_rating,
          (
            SELECT br2.comment
            FROM barber_reviews br2
            WHERE br2.barber_id = b.id
              AND br2.comment IS NOT NULL
              AND TRIM(br2.comment) <> ''
            ORDER BY br2.created_at DESC, br2.id DESC
            LIMIT 1
          ) AS latest_comment
        FROM salon_barbers b
        INNER JOIN salons s
          ON s.id = b.salon_id
        INNER JOIN barber_reviews br
          ON br.barber_id = b.id
        WHERE s.status = 'active' AND EXISTS (SELECT 1 FROM service_categories c WHERE c.slug = s.category_slug AND c.enabled = 1)${categoryCondition}
        GROUP BY
          b.id,
          b.full_name,
          b.speciality,
          b.profile_image,
          s.id,
          s.name
        ORDER BY
          AVG(br.rating) DESC,
          COUNT(br.id) DESC,
          b.full_name ASC
        LIMIT 5
      `, categoryParams);

      // Get the five highest-rated active salons, ranked by average rating,
      // then review count to make ties more useful to customers.
      const [topSalons] = await db.execute(`
        SELECT
          s.id,
          s.name,
          s.city,
          s.address,
          s.description,
          s.cover_image,
          COUNT(r.id) AS review_count,
          ROUND(AVG(r.rating), 1) AS average_rating
        FROM salons s
        INNER JOIN reviews r
          ON r.salon_id = s.id
        WHERE s.status = 'active' AND EXISTS (SELECT 1 FROM service_categories c WHERE c.slug = s.category_slug AND c.enabled = 1)${categoryCondition}
        GROUP BY
          s.id,
          s.name,
          s.city,
          s.address,
          s.description,
          s.cover_image
        ORDER BY
          AVG(r.rating) DESC,
          COUNT(r.id) DESC,
          s.name ASC
        LIMIT 5
      `, categoryParams);

      // Separate search inputs:
      // q = homepage hero search
      // location = location bar
      // service = service filter
      const q = String(req.query.q || "").trim();
      const location = String(req.query.location || "").trim();
      const service = String(req.query.service || "").trim();

      // Validate coordinates supplied by browser geolocation.
      const requestedLat = req.query.lat;
      const requestedLng = req.query.lng;
      const hasValidCoordinates = requestedLat !== undefined && requestedLng !== undefined && requestedLat !== "" && requestedLng !== "" && Number.isFinite(Number(requestedLat)) && Number.isFinite(Number(requestedLng)) && Number(requestedLat) >= -90 && Number(requestedLat) <= 90 && Number(requestedLng) >= -180 && Number(requestedLng) <= 180;
      let searchCoordinates = hasValidCoordinates ? {
        latitude: Number(requestedLat),
        longitude: Number(requestedLng)
      } : null;

      // Convert a manually entered location to coordinates
      // when valid browser coordinates have not been supplied.
      if (location && !searchCoordinates) {
        searchCoordinates = await this.geocodeLocation(location);
      }
      const hasUserCoordinates = Boolean(searchCoordinates);
      const userLat = searchCoordinates?.latitude ?? null;
      const userLng = searchCoordinates?.longitude ?? null;

      // Start with all active salons.
      let sql = `
        SELECT
          s.id,
          s.name,
          s.address,
          s.city,
          s.description,
          s.cover_image,
          s.latitude,
          s.longitude,
          s.category_slug
        FROM salons s
        WHERE s.status = 'active' AND EXISTS (SELECT 1 FROM service_categories c WHERE c.slug = s.category_slug AND c.enabled = 1)${categoryCondition}
      `;
      const params = [...categoryParams];

      // UNIVERSAL HERO SEARCH
      // Search salon names, addresses, cities, descriptions,
      // and available service names/descriptions.
      if (q) {
        const searchTerms = q.toLowerCase().split(/\s+/).filter(Boolean);
        for (const term of searchTerms) {
          const pattern = `%${term}%`;
          sql += `
            AND (
              LOWER(s.name) LIKE ?
              OR LOWER(COALESCE(s.address, '')) LIKE ?
              OR LOWER(COALESCE(s.city, '')) LIKE ?
              OR LOWER(COALESCE(s.description, '')) LIKE ?
              OR EXISTS (
                SELECT 1
                FROM services sv
                WHERE sv.salon_id = s.id
                  AND (
                    LOWER(sv.name) LIKE ?
                    OR LOWER(COALESCE(sv.description, '')) LIKE ?
                  )
              )
            )
          `;
          params.push(pattern, pattern, pattern, pattern, pattern, pattern);
        }
      }

      // Preserve the existing service dropdown filter.
      const servicePatterns = {
        fade: "%fade%",
        beard: "%beard%",
        "full-cut": "%haircut%"
      };
      if (servicePatterns[service]) {
        sql += `
          AND EXISTS (
            SELECT 1
            FROM services sv
            WHERE sv.salon_id = s.id
              AND LOWER(sv.name) LIKE ?
          )
        `;
        params.push(servicePatterns[service]);
      }
      sql += " ORDER BY s.name ASC";
      const [salons] = await db.execute(sql, params);

      // Calculate distance from the selected location.
      for (const salon of salons) {
        const salonLat = Number(salon.latitude);
        const salonLng = Number(salon.longitude);
        const hasSalonCoordinates = salon.latitude !== null && salon.latitude !== undefined && salon.longitude !== null && salon.longitude !== undefined && Number.isFinite(salonLat) && Number.isFinite(salonLng) && salonLat >= -90 && salonLat <= 90 && salonLng >= -180 && salonLng <= 180;
        salon.distanceMiles = searchCoordinates && hasSalonCoordinates ? this.calculateDistanceMiles(searchCoordinates.latitude, searchCoordinates.longitude, salonLat, salonLng) : null;
      }

      // Nearest salons first; salons without coordinates go last.
      if (searchCoordinates) {
        salons.sort((a, b) => {
          if (a.distanceMiles == null) return 1;
          if (b.distanceMiles == null) return -1;
          return a.distanceMiles - b.distanceMiles;
        });
      }

      // Load gallery images for the matching salons.
      const salonIds = salons.map(salon => salon.id);
      if (salonIds.length > 0) {
        const placeholders = salonIds.map(() => "?").join(", ");
        const [images] = await db.execute(`SELECT id, salon_id, image_url
           FROM salon_images
           WHERE salon_id IN (${placeholders})
           ORDER BY created_at DESC`, salonIds);
        for (const salon of salons) {
          salon.galleryImages = images.filter(image => Number(image.salon_id) === Number(salon.id));
        }
      } else {
        for (const salon of salons) {
          salon.galleryImages = [];
        }
      }

      // Render the homepage with all search values.
      res.render("index", {
        title: selectedCategory ? selectedCategory.name + " | Barber Finder" : "Barber Finder | Find your next appointment",
        categories: activeCategories,
        selectedCategory,
        category,
        categoryUrl: slug => categoryUrl(req.query, slug),
        categoryGroups: (selectedCategory ? [selectedCategory] : activeCategories).map(item => ({
          ...item,
          salons: salons.filter(salon => salon.category_slug === item.slug)
        })),
        page: "home",
        salons,
        location,
        service,
        q,
        topBarbers,
        topSalons,
        hasUserCoordinates,
        userLat,
        userLng,
        currentUser: req.session.user || null
      });
    } catch (error) {
      if (error instanceof CategoryError) return res.status(error.status).send(error.message);
      console.error("Homepage error:", error);
      res.status(500).send("Unable to load salons. Please try again.");
    }
  }
  async listSalons(req, res) {
    try {
      const db = this.getPool(),
        active = await categories(db, {
          enabledOnly: true
        });
      const selected = discoverySelection(active, req.query.category);
      const [salons] = await db.execute(`SELECT s.id, s.name, s.address, s.city, s.description, s.category_slug, c.name AS category_name
        FROM salons s JOIN service_categories c ON c.slug = s.category_slug
        WHERE s.status = 'active' AND c.enabled = 1 ${selected ? "AND s.category_slug = ?" : ""}
        ORDER BY s.name, s.id`, selected ? [selected.slug] : []);
      return res.json(salons);
    } catch (error) {
      if (error instanceof CategoryError) return res.status(error.status).json({
        error: error.message
      });
      return res.status(503).json({
        error: "Salon data is unavailable."
      });
    }
  }
}

module.exports = IndexController;
