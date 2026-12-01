"use strict";

/** @file Canonical salon QR links and assigned-owner dashboard QR data. */
function isLocalAddress(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "::1" || host === "::" || /^(fc|fd)[0-9a-f]{2}:|^fe80:/i.test(host) || /^(127|10|0)\./.test(host) || /^192\.168\.|^169\.254\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}

// Use the same canonical address as account emails and booking payments. Never
// encode a manager URL or session details: the salon ID gives a stable public link.
function salonQrInfo(salon, req, env = process.env) {
  const published = salon.status === "active" && Number(salon.category_enabled) === 1;
  let url;
  try {
    const base = new URL(env.APP_BASE_URL || `${req.protocol}://${req.get("host")}`);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) throw new Error("Invalid website address");
    url = new URL(`/salons/${salon.id}`, base);
  } catch {
    return {
      published,
      url: null,
      localPreview: false,
      notice: "The website address needs to be configured before your QR code is available."
    };
  }
  const localPreview = isLocalAddress(url.hostname);
  return {
    published,
    url: url.href,
    localPreview,
    notice: !published ? "Publish your salon and enable its business category before sharing a QR code." : localPreview ? "This QR code uses a local website address. Use your live website address before printing it for customers." : null
  };
}
async function ownedSalonQrCodes(db, ownerId, req, env = process.env) {
  const [salons] = await db.execute(`SELECT s.id, s.name, s.city, s.status, c.enabled AS category_enabled
    FROM salons s LEFT JOIN service_categories c ON c.slug = s.category_slug
    WHERE s.owner_id = ? ORDER BY s.name ASC, s.id ASC`, [ownerId]);
  return salons.map(salon => ({
    ...salon,
    qr: salonQrInfo(salon, req, env)
  }));
}

module.exports = {
  isLocalAddress,
  salonQrInfo,
  ownedSalonQrCodes
};
