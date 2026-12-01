"use strict";

/** Locate homepage search areas and calculate straight-line listing distances. */
class DiscoveryLocation {
  /** Inject the discovery lookup transport and bind its callbacks. */
  constructor({
    fetchImpl = globalThis.fetch
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.geocodeLocation = this.geocodeLocation.bind(this);
    this.calculateDistanceMiles = this.calculateDistanceMiles.bind(this);
  }


  /** Measure great-circle distance in miles for discovery ordering. */
  calculateDistanceMiles(lat1, lon1, lat2, lon2) {
    const toRadians = degrees => degrees * Math.PI / 180;
    const earthRadiusMiles = 3958.7613;
    const latitudeDifference = toRadians(lat2 - lat1);
    const longitudeDifference = toRadians(lon2 - lon1);
    const a = Math.sin(latitudeDifference / 2) ** 2 + Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(longitudeDifference / 2) ** 2;
    const safeA = Math.min(1, Math.max(0, a));
    return 2 * earthRadiusMiles * Math.atan2(Math.sqrt(safeA), Math.sqrt(1 - safeA));
  }


  /** Try a UK postcode first, then a street, town, or area lookup. */
  async geocodeLocation(location) {
    const query = String(location || "").trim();
    if (!query) return null;

    // Try a full UK postcode first.
    const postcodePattern = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
    if (postcodePattern.test(query)) {
      const postcode = query.replace(/\s+/g, "");
      try {
        const response = await this.fetchImpl(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`);
        if (response.ok) {
          const data = await response.json();
          const result = data.result;
          if (result && Number.isFinite(result.latitude) && Number.isFinite(result.longitude)) {
            return {
              latitude: result.latitude,
              longitude: result.longitude
            };
          }
        }
      } catch (error) {
        console.error("Postcode lookup error:", error.message);
      }
    }

    // Try a town, street or area such as Whitehall, London.
    try {
      const params = new URLSearchParams({
        format: "jsonv2",
        q: `${query}, UK`,
        limit: "1"
      });
      const response = await this.fetchImpl(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: {
          "User-Agent": "BarberPlatform/1.0"
        },
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) return null;
      const results = await response.json();
      if (!results.length) return null;
      const latitude = Number(results[0].lat);
      const longitude = Number(results[0].lon);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return null;
      }
      return {
        latitude,
        longitude
      };
    } catch (error) {
      console.error("Place lookup error:", error.message);
      return null;
    }
  }
}

module.exports = DiscoveryLocation;
