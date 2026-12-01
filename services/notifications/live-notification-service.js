"use strict";

/** @file Account-scoped unread snapshots and acknowledgement of actually viewed changes. */
const {
  bookingReference,
  statusLabel
} = require("../bookings/appointment-service");
const {
  loadInbox
} = require("../../routes/messages");
function scope(user, appointment = "a", salon = "s") {
  if (user.role === "customer") return `${appointment}.customer_id = ?`;
  if (user.role === "barber") return `${salon}.owner_id = ?`;
  throw Object.assign(new Error("Notifications are available to customers and approved salon managers."), {
    status: 403
  });
}
async function snapshot(db, user, visibleIds = []) {
  const condition = scope(user),
    messageCondition = scope(user, "c");
  const eventFrom = `FROM appointment_events e JOIN appointments a ON a.id = e.appointment_id
    JOIN salons s ON s.id = a.salon_id
    LEFT JOIN appointment_notification_reads r ON r.appointment_id = a.id AND r.user_id = ?
    WHERE ${condition}`;
  const [[[messageTotals]], conversations, [[eventTotals]], [items]] = await Promise.all([db.execute(`SELECT COALESCE(SUM(m.sender_id <> ? AND m.read_at IS NULL), 0) AS unread,
      COALESCE(MAX(m.id), 0) AS latest_id, COUNT(*) AS total
      FROM messages m JOIN conversations c ON c.id = m.conversation_id JOIN salons s ON s.id = c.salon_id
      WHERE ${messageCondition}`, [user.id, user.id]), loadInbox(db, user, ""), db.execute(`SELECT COUNT(*) AS total, COALESCE(MAX(e.id), 0) AS latest_id,
      COUNT(DISTINCT CASE WHEN e.id > COALESCE(r.last_event_id, 0) THEN a.id END) AS unread ${eventFrom}`, [user.id, user.id]), db.execute(`SELECT a.id, a.status, s.name AS salon_name, sv.name AS service_name,
      MAX(e.id) AS event_id, COUNT(*) AS changes, MAX(e.kind = 'created') AS has_created
      ${eventFrom.replace("WHERE", "JOIN services sv ON sv.id = a.service_id WHERE")}
        AND e.id > COALESCE(r.last_event_id, 0)
      GROUP BY a.id, a.status, s.name, sv.name
      ORDER BY ${visibleIds.length ? `(a.id IN (${visibleIds.map(() => "?").join(",")})) DESC,` : ""} event_id DESC LIMIT 100`, [user.id, user.id, ...visibleIds])]);
  return {
    messages: {
      count: Number(messageTotals.unread),
      version: `${messageTotals.latest_id}:${messageTotals.total}:${messageTotals.unread}`,
      conversations
    },
    appointments: {
      count: Number(eventTotals.unread),
      version: `${eventTotals.latest_id}:${eventTotals.total}`,
      items: items.map(row => ({
        id: Number(row.id),
        eventId: Number(row.event_id),
        changes: Number(row.changes),
        kind: Number(row.has_created) ? "created" : "updated",
        reference: bookingReference(row.id),
        status: row.status,
        statusLabel: statusLabel(row.status),
        salonName: row.salon_name,
        serviceName: row.service_name,
        url: `/appointments/${row.id}/confirmation`
      }))
    }
  };
}
function readSelections(body) {
  if (!Array.isArray(body?.appointments) || !body.appointments.length || body.appointments.length > 50) {
    throw Object.assign(new Error("Choose appointments to mark as viewed."), {
      status: 400
    });
  }
  const selections = body.appointments.map(item => {
    if (!item || !Number.isSafeInteger(item.id) || item.id < 1 || item.id > 4294967295 || !Number.isSafeInteger(item.eventId) || item.eventId < 1) {
      throw Object.assign(new Error("Invalid appointment notification."), {
        status: 400
      });
    }
    return {
      id: item.id,
      eventId: item.eventId
    };
  });
  if (new Set(selections.map(item => item.id)).size !== selections.length) {
    throw Object.assign(new Error("Choose each appointment once."), {
      status: 400
    });
  }
  return selections;
}
async function markViewed(db, user, selections) {
  const condition = scope(user);
  for (const item of selections) {
    // The per-appointment event bound comes from the displayed snapshot, so a
    // newer change arriving while the page is being refreshed stays unread.
    await db.execute(`INSERT INTO appointment_notification_reads (user_id, appointment_id, last_event_id)
      SELECT ?, a.id, MAX(e.id) FROM appointment_events e JOIN appointments a ON a.id = e.appointment_id
      JOIN salons s ON s.id = a.salon_id
      WHERE ${condition} AND a.id = ? AND e.id <= ? GROUP BY a.id
      ON DUPLICATE KEY UPDATE last_event_id = GREATEST(last_event_id, VALUES(last_event_id))`, [user.id, user.id, item.id, item.eventId]);
  }
}

module.exports = {
  snapshot,
  readSelections,
  markViewed
};
