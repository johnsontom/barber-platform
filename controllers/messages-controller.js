"use strict";

/** @file HTTP handlers and route registration for messages. */
const express = require("express");
const {
  formToken,
  csrf,
  writeLimit
} = require("../middleware/platform-security");
const {
  asDate,
  positiveInteger
} = require("../services/bookings/appointment-service");
const MAX_MESSAGE_LENGTH = 4000;
const MAX_SEARCH_LENGTH = 120;
const INBOX_LIMIT = 100;
const SEARCH_RESULT_LIMIT = 25;
const FEED_LIMIT = 100;
function requestedJson(req) {
  return req.xhr || String(req.get("accept") || "").includes("application/json");
}
function normalizeSearch(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, MAX_SEARCH_LENGTH);
}
function likeTerm(value) {
  return `%${String(value).replace(/[\\%_]/g, "\\$&")}%`;
}
function dateOrNull(value) {
  if (!value) return null;
  const date = asDate(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
function timeLabel(value) {
  const date = dateOrNull(value);
  return date ? date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit"
  }) : "";
}
function dayLabel(value) {
  const date = dateOrNull(value);
  return date ? date.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }) : "";
}
function conversationDateLabel(value) {
  const date = dateOrNull(value);
  if (!date) return "";
  const today = new Date();
  const sameDay = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
  if (sameDay) return timeLabel(date);
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === today.getFullYear() ? {} : {
      year: "numeric"
    })
  });
}
function initials(name) {
  return String(name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join("");
}
function truncateText(value, maxLength = 120) {
  const clean = String(value || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}
function snippetAround(value, query, maxLength = 130) {
  const source = String(value || "").replace(/\s+/g, " ").trim();
  if (!source) return "";
  if (!query) return truncateText(source, maxLength);
  const matchIndex = source.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
  if (matchIndex < 0) return truncateText(source, maxLength);
  const start = Math.max(0, matchIndex - 38);
  const end = Math.min(source.length, start + maxLength);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < source.length ? "…" : "";
  return `${prefix}${source.slice(start, end).trim()}${suffix}`;
}
function highlightSegments(value, query) {
  const source = String(value || "");
  if (!query) return [{
    text: source,
    match: false
  }];
  const lowerSource = source.toLocaleLowerCase();
  const lowerQuery = query.toLocaleLowerCase();
  const segments = [];
  let cursor = 0;
  let matchIndex = lowerSource.indexOf(lowerQuery, cursor);
  while (matchIndex >= 0) {
    if (matchIndex > cursor) {
      segments.push({
        text: source.slice(cursor, matchIndex),
        match: false
      });
    }
    segments.push({
      text: source.slice(matchIndex, matchIndex + query.length),
      match: true
    });
    cursor = matchIndex + query.length;
    matchIndex = lowerSource.indexOf(lowerQuery, cursor);
  }
  if (cursor < source.length) {
    segments.push({
      text: source.slice(cursor),
      match: false
    });
  }
  return segments.length ? segments : [{
    text: source,
    match: false
  }];
}
function formatMessage(row, viewerId, query, conversation) {
  const createdAt = dateOrNull(row.created_at);
  const senderId = Number(row.sender_id);
  return {
    id: Number(row.id),
    senderId,
    senderName: senderId === Number(conversation.customer_id) ? conversation.customer_name || "Customer" : conversation.salon_name || "Salon",
    mine: senderId === Number(viewerId),
    body: row.body,
    segments: highlightSegments(row.body, query),
    createdAt,
    createdAtIso: createdAt ? createdAt.toISOString() : "",
    timeLabel: timeLabel(createdAt),
    dateLabel: dayLabel(createdAt)
  };
}
function addDateSeparators(messages) {
  let previousDay = null;
  return messages.map(message => {
    const showDate = message.dateLabel !== previousDay;
    previousDay = message.dateLabel;
    return {
      ...message,
      showDate
    };
  });
}
async function loadConversation(connection, conversationId, user) {
  const [rows] = await connection.execute(`SELECT
       c.id,
       c.salon_id,
       c.customer_id,
       c.created_at,
       c.updated_at,
       s.name AS salon_name,
       s.address AS salon_address,
       s.city AS salon_city,
       s.owner_id,
       s.status AS salon_status,
       customer.full_name AS customer_name,
       customer.email AS customer_email,
       owner.approval_status AS owner_approval_status
     FROM conversations c
     JOIN salons s ON s.id = c.salon_id
     JOIN users customer ON customer.id = c.customer_id
     LEFT JOIN users owner ON owner.id = s.owner_id
     WHERE c.id = ?
     LIMIT 1`, [conversationId]);
  if (!rows.length) return null;
  const conversation = rows[0];
  const isCustomer = user.role === "customer" && Number(conversation.customer_id) === Number(user.id);
  const isManager = user.role === "barber" && conversation.owner_id !== null && Number(conversation.owner_id) === Number(user.id) && conversation.owner_approval_status === "approved";
  if (!isCustomer && !isManager) return null;
  return {
    ...conversation,
    viewerRole: isCustomer ? "customer" : "manager",
    otherName: isCustomer ? conversation.salon_name : conversation.customer_name,
    otherSubtitle: isCustomer ? [conversation.salon_address, conversation.salon_city].filter(Boolean).join(", ") : `Customer · ${conversation.salon_name}`,
    otherInitials: initials(isCustomer ? conversation.salon_name : conversation.customer_name)
  };
}
async function markConversationRead(connection, conversationId, userId) {
  await connection.execute(`UPDATE messages
     SET read_at = NOW()
     WHERE conversation_id = ?
       AND sender_id <> ?
       AND read_at IS NULL`, [conversationId, userId]);
}
async function loadInbox(connection, user, search) {
  if (!["customer", "barber"].includes(user.role)) return null;
  const params = [];
  const where = [];
  if (user.role === "customer") {
    where.push("c.customer_id = ?");
  } else {
    where.push("s.owner_id = ?");
    where.push("owner.approval_status = 'approved'");
  }
  let matchColumns = "NULL AS match_body, NULL AS match_at";
  if (search) {
    matchColumns = `matching.body AS match_body, matching.created_at AS match_at`;
  }
  let matchJoin = "";
  if (search) {
    matchJoin = `LEFT JOIN messages matching
      ON matching.id = (
        SELECT matching_last.id
        FROM messages matching_last
        WHERE matching_last.conversation_id = c.id
          AND matching_last.body LIKE ?
        ORDER BY matching_last.created_at DESC, matching_last.id DESC
        LIMIT 1
      )`;
  }

  // Keep bind values in SQL text order: unread-count subquery first, then the
  // optional matching-message join, then the access filter and search terms.
  params.push(user.id);
  if (search) {
    params.push(likeTerm(search));
  }
  params.push(user.id);
  if (search) {
    const term = likeTerm(search);
    where.push(`(
      s.name LIKE ?
      OR customer.full_name LIKE ?
      OR EXISTS (
        SELECT 1
        FROM messages searched
        WHERE searched.conversation_id = c.id
          AND searched.body LIKE ?
      )
    )`);
    params.push(term, term, term);
  }
  const [rows] = await connection.execute(`SELECT
       c.id,
       c.salon_id,
       c.customer_id,
       c.created_at,
       c.updated_at,
       s.name AS salon_name,
       s.address AS salon_address,
       s.city AS salon_city,
       customer.full_name AS customer_name,
       latest.body AS last_message,
       latest.id AS last_message_id,
       latest.created_at AS last_message_at,
       latest.sender_id AS last_sender_id,
       ${matchColumns},
       (
         SELECT COUNT(1)
         FROM messages unread
         WHERE unread.conversation_id = c.id
           AND unread.sender_id <> ?
           AND unread.read_at IS NULL
       ) AS unread_count
     FROM conversations c
     JOIN salons s ON s.id = c.salon_id
     JOIN users customer ON customer.id = c.customer_id
     LEFT JOIN users owner ON owner.id = s.owner_id
     LEFT JOIN messages latest
       ON latest.id = (
         SELECT latest_id.id
         FROM messages latest_id
         WHERE latest_id.conversation_id = c.id
         ORDER BY latest_id.created_at DESC, latest_id.id DESC
         LIMIT 1
       )
     ${matchJoin}
     WHERE ${where.map(clause => `(${clause})`).join(" AND ")}
     ORDER BY COALESCE(latest.created_at, c.created_at) DESC, c.id DESC
     LIMIT ${INBOX_LIMIT}`, params);
  return rows.map(row => {
    const lastAt = row.last_message_at || row.updated_at || row.created_at;
    const unreadCount = Number(row.unread_count || 0);
    const customerName = row.customer_name || "Customer";
    const salonName = row.salon_name || "Salon";
    return {
      id: Number(row.id),
      customerId: Number(row.customer_id),
      salonId: Number(row.salon_id),
      salonName,
      customerName,
      otherName: user.role === "customer" ? salonName : customerName,
      subtitle: user.role === "customer" ? [row.salon_address, row.salon_city].filter(Boolean).join(", ") : salonName,
      initials: initials(user.role === "customer" ? salonName : customerName),
      lastMessage: row.last_message ? truncateText(row.last_message, 105) : "Conversation started — say hello.",
      lastMessageAt: lastAt,
      lastMessageAtLabel: conversationDateLabel(lastAt),
      lastSenderIsMe: Number(row.last_sender_id) === Number(user.id),
      lastMessageId: Number(row.last_message_id || 0),
      unreadCount,
      matchSnippet: search && row.match_body ? snippetAround(row.match_body, search) : null,
      matchAtLabel: row.match_at ? conversationDateLabel(row.match_at) : null
    };
  });
}
async function loadMessages(connection, conversationId, viewerId, query, afterId, conversation) {
  const params = [conversationId];
  let afterClause = "";
  if (afterId !== null) {
    afterClause = "AND m.id > ?";
    params.push(afterId);
  }
  const [rows] = await connection.execute(`SELECT
       m.id,
       m.sender_id,
       m.body,
       m.created_at,
       m.read_at
     FROM messages m
     WHERE m.conversation_id = ?
       ${afterClause}
     ORDER BY m.created_at ASC, m.id ASC
     ${afterId !== null ? `LIMIT ${FEED_LIMIT}` : ""}`, params);
  return addDateSeparators(rows.map(row => formatMessage(row, viewerId, query, conversation)));
}
async function loadThreadSearch(connection, conversationId, viewerId, search, conversation) {
  if (!search) return {
    count: 0,
    matches: []
  };
  const [countRows] = await connection.execute(`SELECT COUNT(1) AS match_count
     FROM messages
     WHERE conversation_id = ? AND body LIKE ?`, [conversationId, likeTerm(search)]);
  const [rows] = await connection.execute(`SELECT
       m.id,
       m.sender_id,
       m.body,
       m.created_at,
       m.read_at
     FROM messages m
     WHERE m.conversation_id = ? AND m.body LIKE ?
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT ${SEARCH_RESULT_LIMIT}`, [conversationId, likeTerm(search)]);
  return {
    count: Number(countRows[0]?.match_count || 0),
    matches: rows.map(row => {
      const message = formatMessage(row, viewerId, search, conversation);
      return {
        ...message,
        snippet: snippetAround(row.body, search, 155)
      };
    })
  };
}


/** Messages HTTP controller. Request data stays local to each handler. */
class MessagesController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireLogin,
    moderation = null
  }) {
    this.getPool = getPool;
    this.requireLogin = requireLogin;
    this.moderation = moderation;
    this.get = this.get.bind(this);
    this.postSalonBySalonId = this.postSalonBySalonId.bind(this);
    this.getById = this.getById.bind(this);
    this.postByIdMessages = this.postByIdMessages.bind(this);
    this.getByIdFeed = this.getByIdFeed.bind(this);
    this.router = express.Router();
    this.guard = this.moderation ? [writeLimit(), csrf] : [];
    this.registerRoutes();
  }


  /** GET /. */
  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use(this.requireLogin);
    this.router.get("/", this.get);
    this.router.post("/salon/:salonId", ...this.guard, this.postSalonBySalonId);
    this.router.get("/:id", this.getById);
    this.router.post("/:id/messages", ...this.guard, this.postByIdMessages);
    this.router.get("/:id/feed", this.getByIdFeed);
  }
  async get(req, res) {
    if (!["customer", "barber"].includes(req.session.user.role)) {
      return res.status(403).send("Messaging is available to customers and salon owners.");
    }
    const search = normalizeSearch(req.query.q);
    try {
      const db = this.getPool();
      const conversations = await loadInbox(db, req.session.user, search);
      return res.render("messages", {
        title: "Messages | Barber Platform",
        user: req.session.user,
        platformToken: formToken(req),
        conversations,
        query: search,
        selectedConversation: null,
        messages: [],
        searchMatches: [],
        searchCount: 0,
        lastMessageId: 0,
        notice: req.query.sent ? "sent" : null,
        error: req.query.error || null
      });
    } catch (error) {
      console.error("Message inbox error:", {
        code: error.code
      });
      return res.status(500).send("Unable to load your messages.");
    }
  }


  /** POST /salon/:salonId. */
  async postSalonBySalonId(req, res) {
    if (req.session.user.role !== "customer") {
      return res.status(403).send("Only customers can start a salon conversation.");
    }
    const salonId = positiveInteger(req.params.salonId);
    if (salonId === null) {
      return res.status(400).send("Invalid salon.");
    }
    try {
      const db = this.getPool();
      const [salons] = await db.execute(`SELECT s.id
         FROM salons s
         JOIN users owner ON owner.id = s.owner_id
         JOIN service_categories category ON category.slug = s.category_slug
         WHERE s.id = ? AND category.enabled = 1
           AND s.status = 'active'
           AND owner.role = 'barber'
           AND owner.approval_status = 'approved'
         LIMIT 1`, [salonId]);
      if (!salons.length) {
        return res.status(409).send("This salon has not enabled customer messaging yet.");
      }
      const [result] = await db.execute(`INSERT INTO conversations (salon_id, customer_id)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)`, [salonId, req.session.user.id]);
      return res.redirect(`/messages/${result.insertId}`);
    } catch (error) {
      console.error("Start conversation error:", {
        code: error.code
      });
      return res.status(500).send("Unable to start that conversation.");
    }
  }


  /** GET /:id. */
  async getById(req, res) {
    const conversationId = positiveInteger(req.params.id);
    if (conversationId === null) {
      return res.status(404).send("Conversation not found.");
    }
    const search = normalizeSearch(req.query.q);
    try {
      const db = this.getPool();
      const conversation = await loadConversation(db, conversationId, req.session.user);
      if (!conversation) {
        return res.status(404).send("Conversation not found.");
      }
      await markConversationRead(db, conversationId, req.session.user.id);
      const [messages, threadSearch, conversations] = await Promise.all([loadMessages(db, conversationId, req.session.user.id, search, null, conversation), loadThreadSearch(db, conversationId, req.session.user.id, search, conversation), loadInbox(db, req.session.user, "")]);
      return res.render("messages", {
        title: `${conversation.otherName} | Messages`,
        user: req.session.user,
        platformToken: formToken(req),
        conversations,
        query: search,
        selectedConversation: conversation,
        messages,
        searchMatches: threadSearch.matches,
        searchCount: threadSearch.count,
        lastMessageId: messages.length ? messages[messages.length - 1].id : 0,
        notice: req.query.sent ? "sent" : null,
        error: req.query.error || null
      });
    } catch (error) {
      console.error("Conversation view error:", {
        code: error.code
      });
      return res.status(500).send("Unable to load that conversation.");
    }
  }


  /** POST /:id/messages. */
  async postByIdMessages(req, res) {
    const conversationId = positiveInteger(req.params.id);
    const body = String(req.body.body || "").replace(/\r\n/g, "\n").trim();
    if (conversationId === null) {
      return res.status(404).json({
        error: "Conversation not found."
      });
    }
    if (!body) {
      return res.status(400).json({
        error: "Write a message before sending."
      });
    }
    if (body.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        error: `Messages must be ${MAX_MESSAGE_LENGTH.toLocaleString("en-GB")} characters or fewer.`
      });
    }
    let connection;
    try {
      const db = this.getPool();
      const conversation = await loadConversation(db, conversationId, req.session.user);
      if (!conversation) {
        return res.status(404).json({
          error: "Conversation not found."
        });
      }
      connection = await db.getConnection();
      await connection.beginTransaction();
      let assessment = null;
      if (this.moderation) {
        assessment = await this.moderation.inspect(connection, {
          conversationId,
          userId: req.session.user.id,
          body,
          requestId: req.body.request_id,
          acknowledged: req.body.warning_acknowledged === true || req.body.warning_acknowledged === "true"
        });
        if (assessment.blocked) {
          await connection.commit();
          return res.status(assessment.level === "warning" ? 422 : 403).json({
            error: assessment.message,
            moderation: assessment
          });
        }
        const [[duplicate]] = await connection.execute(`SELECT m.* FROM chat_message_requests r JOIN messages m ON m.id=r.message_id WHERE r.user_id=? AND r.request_hash=?`, [req.session.user.id, assessment.hash]);
        if (duplicate) {
          await connection.commit();
          return res.json({
            ok: true,
            message: formatMessage(duplicate, req.session.user.id, "", conversation)
          });
        }
      }
      const [result] = await connection.execute(`INSERT INTO messages (conversation_id, sender_id, body)
         VALUES (?, ?, ?)`, [conversationId, req.session.user.id, body]);
      if (assessment) await connection.execute("INSERT INTO chat_message_requests (user_id,request_hash,message_id) VALUES (?,?,?)", [req.session.user.id, assessment.hash, result.insertId]);
      await connection.execute(`UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [conversationId]);
      await connection.commit();
      const message = formatMessage({
        id: result.insertId,
        sender_id: req.session.user.id,
        body,
        created_at: new Date()
      }, req.session.user.id, "", conversation);
      if (requestedJson(req)) {
        return res.status(201).json({
          ok: true,
          message
        });
      }
      return res.redirect(303, `/messages/${conversationId}#message-${result.insertId}`);
    } catch (error) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          console.error("Message rollback error:", {
            code: rollbackError.code
          });
        }
      }
      console.error("Send message error:", {
        code: error.code
      });
      if (error.status) return res.status(error.status).json({
        error: error.message
      });
      if (requestedJson(req)) {
        return res.status(500).json({
          error: "Unable to send that message."
        });
      }
      return res.status(500).send("Unable to send that message.");
    } finally {
      if (connection) connection.release();
    }
  }


  /** GET /:id/feed. */
  async getByIdFeed(req, res) {
    const conversationId = positiveInteger(req.params.id);
    const after = Math.max(0, Number(req.query.after) || 0);
    if (conversationId === null) {
      return res.status(404).json({
        error: "Conversation not found."
      });
    }
    try {
      const db = this.getPool();
      const conversation = await loadConversation(db, conversationId, req.session.user);
      if (!conversation) {
        return res.status(404).json({
          error: "Conversation not found."
        });
      }
      await markConversationRead(db, conversationId, req.session.user.id);
      const messages = await loadMessages(db, conversationId, req.session.user.id, "", after, conversation);
      return res.json({
        ok: true,
        messages,
        latestId: messages.length ? messages[messages.length - 1].id : after
      });
    } catch (error) {
      console.error("Message feed error:", {
        code: error.code
      });
      return res.status(500).json({
        error: "Unable to refresh messages."
      });
    }
  }
}

module.exports = {
  MessagesController,
  loadInbox
};
