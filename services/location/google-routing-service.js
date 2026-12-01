"use strict";

const {
  HOME_SETUP_MINUTES,
  BookingError,
  validateAddress
} = require("../bookings/home-visit-service");
const {
  createGoogleFetch
} = require("./google-http-client");
function preciseUkAddress(result) {
  const components = result?.address_components || [];
  const has = type => components.some(c => c.types?.includes(type));
  const location = result?.geometry?.location;
  return result && !result.partial_match && ["ROOFTOP", "RANGE_INTERPOLATED"].includes(result.geometry?.location_type) && has("route") && has("postal_code") && (has("street_number") || has("premise") || has("subpremise") || result.types?.includes("premise")) && components.some(c => c.types?.includes("country") && c.short_name === "GB") && Number.isFinite(location?.lat) && Number.isFinite(location?.lng) && Math.abs(location.lat) <= 90 && Math.abs(location.lng) <= 180;
}

// Provider boundary:
// geocode(address)
// reverseGeocode({ latitude, longitude })
// resolveOrigin(origin)
// roundTrip({ origin, destination, arrival, serviceDuration })
//
// No customer-address logging or cache.
/** Google Routing Service. Dependencies and shared workflow state belong to this instance. */
class GoogleRoutingService {
  /** Store dependencies and initialise this service instance. */
  constructor({
    apiKey = process.env.GOOGLE_MAPS_SERVER_KEY,
    fetchImpl = createGoogleFetch()
  } = {}) {
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
    this.request = this.request.bind(this);
    this.geocode = this.geocode.bind(this);
    this.reverseGeocode = this.reverseGeocode.bind(this);
    this.resolveOrigin = this.resolveOrigin.bind(this);
    this.leg = this.leg.bind(this);
    this.roundTrip = this.roundTrip.bind(this);
  }


  /** Call the routing provider and sanitise unavailable or invalid provider responses. */
  async request(url, options = {}) {
    if (!this.apiKey) {
      throw new BookingError("Home visits are temporarily unavailable. Routing has not been configured.", 503, "routing_unavailable");
    }
    try {
      const response = await this.fetchImpl(url, {
        ...options,
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) {
        throw new Error();
      }
      const data = await response.json();
      if (data.error) {
        throw new Error();
      }
      return data;
    } catch {
      // Never expose provider responses, URLs or credentials.
      throw new BookingError("We could not verify the road journey. Please try again later.", 503, "routing_unavailable");
    }
  }


  /** Resolve a precise UK street address before pricing a home visit. */
  async geocode(value) {
    const address = validateAddress(value);
    if (!this.apiKey) {
      throw new BookingError("Home visits are temporarily unavailable. Routing has not been configured.", 503, "routing_unavailable");
    }
    const params = new URLSearchParams({
      address,
      components: "country:GB",
      key: this.apiKey
    });
    const data = await this.request(`https://maps.googleapis.com/maps/api/geocode/json?${params}`);
    if (data.status !== "OK") {
      if (data.status === "ZERO_RESULTS") {
        throw new BookingError("We could not find that address. Check the street address and postcode.", 422, "address");
      }
      if (data.status === "REQUEST_DENIED") {
        const detail = String(data.error_message || "");
        const message = /API key.*(?:invalid|not valid)/i.test(detail) ? "Google rejected the configured API key. Check GOOGLE_MAPS_SERVER_KEY." : /billing/i.test(detail) ? "Google requires billing to be enabled for address verification." : /(?:referer|referrer) restrictions?/i.test(detail) ? "Google rejected the key's website restrictions. Address verification needs a server key with IP restrictions." : /IP address|This IP, site or mobile application is not authorized/i.test(detail) ? "Google rejected the server's outgoing IP. Check the key's allowed IP addresses." : "Google denied Geocoding API access. Enable Geocoding API and allow it in the server key's API restrictions.";
        throw new BookingError(message, 503, "routing_unavailable");
      }
      if (["OVER_QUERY_LIMIT", "OVER_DAILY_LIMIT"].includes(data.status)) {
        throw new BookingError("Google's address-verification quota is unavailable. Check the project's billing and API limits.", 503, "routing_unavailable");
      }
      throw new BookingError("Address verification is temporarily unavailable.", 503, "routing_unavailable");
    }
    const results = Array.isArray(data.results) ? data.results : [];
    const result = results[0];
    if (results.length !== 1 || !preciseUkAddress(result)) {
      throw new BookingError("Enter a precise UK street address and postcode; an area or partial address cannot be booked.", 422, "address");
    }
    return {
      latitude: result.geometry.location.lat,
      longitude: result.geometry.location.lng,
      address: result.formatted_address
    };
  }


  /** Turn permitted browser coordinates into an editable UK street address. */
  async reverseGeocode({
    latitude,
    longitude
  } = {}) {
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      throw new BookingError("Your location is invalid. Try again, or enter your address manually.", 400, "location");
    }
    const params = new URLSearchParams({
      latlng: `${latitude},${longitude}`,
      key: this.apiKey
    });
    const data = await this.request(`https://maps.googleapis.com/maps/api/geocode/json?${params}`);
    if (data.status === "ZERO_RESULTS") {
      throw new BookingError("We could not find a precise address for your location. Enter your full street address and postcode manually.", 422, "address");
    }
    if (data.status !== "OK") {
      throw new BookingError("Google could not verify your location. Check the server's Geocoding API access and try again.", 503, "routing_unavailable");
    }
    const results = Array.isArray(data.results) ? data.results : [];
    const result = results.find(preciseUkAddress);
    if (!result) {
      throw new BookingError("We could not find a precise UK address for your location. Enter your full street address and postcode manually.", 422, "address");
    }
    return {
      address: validateAddress(result.formatted_address)
    };
  }


  /** Resolve the authoritative saved salon address for a home-visit journey. */
  async resolveOrigin(origin) {
    if (typeof origin?.address === "string") {
      return this.geocode(origin.address);
    }
    if (typeof origin?.latitude === "number" && typeof origin?.longitude === "number" && Math.abs(origin.latitude) <= 90 && Math.abs(origin.longitude) <= 180) {
      return origin;
    }
    throw new BookingError("The salon departure location is invalid.", 503, "origin");
  }


  /** Request one road journey with its departure time and traffic estimate. */
  async leg(origin, destination, departure) {
    if (departure <= new Date()) {
      throw new BookingError("Choose a later arrival time so the barber has time to travel.", 409, "past_departure");
    }
    const waypoint = point => ({
      location: {
        latLng: {
          latitude: point.latitude,
          longitude: point.longitude
        }
      }
    });
    const data = await this.request("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": this.apiKey,
        "X-Goog-FieldMask": "routes.distanceMeters,routes.duration"
      },
      body: JSON.stringify({
        origin: waypoint(origin),
        destination: waypoint(destination),
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE",
        departureTime: departure.toISOString()
      })
    });
    const route = data.routes?.[0];
    const match = /^(\d+(?:\.\d+)?)s$/.exec(route?.duration || "");
    const seconds = match ? Number(match[1]) : NaN;
    if (!Number.isInteger(route?.distanceMeters) || route.distanceMeters < 0 || !Number.isFinite(seconds) || seconds <= 0 || seconds > 86400) {
      throw new BookingError("No usable road journey was returned for this address.", 422, "no_route");
    }
    return {
      distanceMeters: route.distanceMeters,
      durationMinutes: Math.ceil(seconds / 60)
    };
  }


  /** Calculate the outward and return journeys around the full treatment schedule. */
  async roundTrip({
    origin,
    destination,
    arrival,
    serviceDuration
  }) {
    // Estimate the outbound journey and work backwards
    // from the requested arrival time.

    let outbound = await this.leg(origin, destination, arrival);
    let stable = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const departure = new Date(arrival.getTime() - outbound.durationMinutes * 60000);
      const updated = await this.leg(origin, destination, departure);
      if (updated.durationMinutes === outbound.durationMinutes) {
        outbound = updated;
        stable = true;
        break;
      }
      outbound = updated;
    }
    if (!stable) {
      throw new BookingError("Traffic estimates for this arrival are changing. Choose another time or try again later.", 409, "traffic_changed");
    }
    const returning = await this.leg(destination, origin, new Date(arrival.getTime() + (serviceDuration + HOME_SETUP_MINUTES) * 60000));
    return {
      outbound,
      return: returning
    };
  }
}


/** Compatibility factory; new code may construct GoogleRoutingService directly. */
function createGoogleRouting(...args) {
  return new GoogleRoutingService(...args);
}

module.exports = {
  createGoogleRouting,
  GoogleRoutingService
};
