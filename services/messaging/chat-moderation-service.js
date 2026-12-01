"use strict";

const crypto = require("crypto");
const {
  transaction
} = require("../payments/booking-payment-service");
const BLOCK_MESSAGE = "To protect your booking and keep appointments secure, contact details and off-platform booking arrangements aren't allowed in Barber Finder chats. You can continue your conversation and arrange your appointment through Barber Finder.";
const DIGITS = {
  zero: "0",
  oh: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9"
};
function normalize(text) {
  return String(text).normalize("NFKC").replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}
function offlineBookingAttempt(text) {
  // Normalize the reported typo and common spacing without treating a user's
  // connection status as a booking request. Match the request's own phrase.
  const intentText = text.replace(/\boff[\s-]*(?:line|liune)\b|\bofline\b/g, "offline");
  const qualifier = "(?:an?|the|this|that|my|your|our|next|haircut|appointments?|bookings?|visit|session|it|with|you|me|us|for|today|tomorrow|instead|directly|please)";
  const requests = [new RegExp(`\\b(?:book(?:ing|s)?|arrang(?:e|ing)|schedul(?:e|ing)|reserv(?:e|ing))\\b(?:\\s+${qualifier}){0,10}\\s+offline\\b`, "g"), new RegExp(`\\b(?:do|make|offer|accept|want|prefer|allow|arrange)\\b(?:\\s+${qualifier}){0,6}\\s+offline[\\s-]+(?:bookings?|appointments?)\\b`, "g")];
  const refusal = /\b(?:don't|dont|do not|won't|will not|can't|cannot|mustn't|must not|shouldn't|should not|wouldn't|would not|never|not)\s+(?:(?:want|need|prefer|intend|plan|allow)\s+(?:to\s+)?)?$/;
  for (const request of requests) {
    for (const match of intentText.matchAll(request)) {
      const prefix = intentText.slice(Math.max(0, match.index - 70), match.index);
      if (!refusal.test(prefix)) return true;
    }
  }
  return false;
}
function classify(message) {
  let text = normalize(message);
  for (const word of ["instagram", "snapchat", "tiktok", "facebook", "whatsapp", "telegram", "discord"]) {
    const spaced = new RegExp("\\b" + word.split("").join("[\\s._-]*") + "\\b", "g");
    text = text.replace(spaced, word);
  }
  const categories = new Set();
  const phoneContext = /\b(?:phone|whatsapp|call me|text me|(?:my|your|contact|mobile) number)\b/.test(text);
  const phoneSource = phoneContext ? text : text.replace(/\b(?:0?[1-9]|[12]\d|3[01])[/-](?:0?[1-9]|1[0-2])[/-](?:19|20|21)\d{2}\b/g, "[date]");
  const numberText = phoneSource.replace(/\b(double|triple)\s+(zero|oh|one|two|three|four|five|six|seven|eight|nine|\d)\b/g, (_, repeat, digit) => (DIGITS[digit] || digit).repeat(repeat === "double" ? 2 : 3)).replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g, word => DIGITS[word]);
  const phones = numberText.match(/(?:\+|\b)(?:\d[\s().,\-_/]*){7,16}/g) || [];
  for (const candidate of phones) {
    const digits = candidate.replace(/\D/g, "");
    if (/^0[1-9]\d{8,9}$/.test(digits) || /^00[1-9]\d{6,13}$/.test(digits) || /^(?:44|0044)[1-9]\d{9}$/.test(digits) || digits.length >= 7 && digits.length <= 15 && phoneContext || candidate.startsWith("+") && digits.length >= 7 && digits.length <= 15) categories.add("phone_number");
  }
  // Remove common disguises before matching; letter-spaced addresses compact.
  const emailWords = text.replace(/\b(?:[a-z0-9][ \t]){2,}[a-z0-9]\b/g, value => value.replace(/\s/g, ""));
  const safeEmailText = emailWords.replace(/\s*[\[(]\s*at\s*[\])]\s*|\s+at\s+/g, "@").replace(/\s*[\[(]\s*dot\s*[\])]\s*|\s+dot\s+/g, ".");
  const disguised = /\bat\b.{0,120}\bdot\b/.test(text);
  if (/[a-z0-9_%+.-]+\s*@\s*[a-z0-9.-]+\s*\.\s*[a-z]{2,24}\b/.test(text) || /[a-z0-9_%+.-]+\s+(?:\(at\)|\[at\]|at)\s+[a-z0-9.-]+\.[a-z]{2,24}\b/.test(text) || text.includes("@") && /[a-z0-9_%+.-]+\s*@\s*[a-z0-9.-]+\s*\.\s*[a-z]{2,24}\b/.test(emailWords) || disguised && /[a-z0-9_%+.-]+@[a-z0-9.-]+\.(?:com|org|net|uk|io|edu|gov|info|me|de|fr|au|biz|app|dev)\b/.test(safeEmailText)) categories.add("email_address");
  const social = "(?:instagram|insta|snapchat|snap|tik\\s*tok|facebook|telegram|discord|signal|twitter|linkedin|whatsapp|whats\\s*app|youtube)";
  if (/(?:https?:\/\/|www\.)?(?:[a-z0-9-]+\.)?(?:instagram|snapchat|tiktok|facebook|fb|twitter|x|linkedin|youtube|wa|discord)\.(?:com|me|gg|be)\b|t\.me\//.test(safeEmailText.replace(/@/g, " at ")) || new RegExp(`${social}.{0,40}@[a-z0-9_.]+`).test(text) || new RegExp(`${social}\\s*[:=]\\s*@?[a-z0-9_]`).test(text) || new RegExp(`(?:can we|let's|we can)\\s+(?:talk|chat|speak|message).{0,30}\\b${social}\\b`).test(text) || new RegExp(`(?:my|our)\\s+${social}\\s+(?:is|username|handle|account)\\b`).test(text) || new RegExp(`(?:follow|add|dm|message|contact|reach|text|call|send|find)\\s+(?:me|us|you|your).{0,35}\\b${social}\\b`).test(text)) categories.add("external_contact");
  const contactRequest = /\b(?:send|give|share|what(?:'s| is)|can i have|let me have)\b.{0,35}\b(?:your|me|us)\b.{0,25}\b(?:number|email|contact details|phone|whatsapp|handle)\b/;
  if (contactRequest.test(text)) categories.add("contact_request");
  const offPlatform = /\b(?:book|booking|arrange|appointment|visit|meet|deal)\b.{0,55}\b(?:privately|off[ -]?platform|outside (?:the |this )?(?:website|platform|app)|directly with me)\b|\b(?:don't|do not|no need to|you don't need to)\s+(?:book|pay|use)\b.{0,45}\b(?:website|platform|booking fee|here)\b|\b(?:avoid|skip|bypass|save|without|waive)\b.{0,30}\b(?:booking|platform) fee\b|\bbook directly with (?:me|us)\b/;
  if (offPlatform.test(text) || offlineBookingAttempt(text) || /\b(?:cheaper|discount)\b.{0,55}\b(?:pay|book)\b.{0,15}\bdirect(?:ly)?\b/.test(text)) categories.add("off_platform_booking");
  if (categories.size) return {
    level: "block",
    categories: [...categories],
    message: BLOCK_MESSAGE,
    blocked: true
  };
  if (/\b(?:talk|chat|discuss)\b.{0,25}\bprivately\b|\b(?:book|pay)\s+direct(?:ly)?\b|\b@[a-z][a-z0-9_.]{2,}\b/.test(text)) return {
    level: "warning",
    categories: ["possible_external_arrangement"],
    blocked: true,
    message: "This message may suggest an external arrangement. Please edit it to keep booking on Barber Finder. If you mean a normal service discussion, you can confirm and send it."
  };
  return {
    level: "allow",
    categories: [],
    blocked: false,
    message: null
  };
}
function requestHash(conversationId, userId, body, requestId) {
  if (typeof requestId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(requestId)) throw Object.assign(new Error("Reload the chat and try again."), {
    status: 400
  });
  return crypto.createHash("sha256").update(JSON.stringify([conversationId, userId, body, requestId])).digest("hex");
}


/** Chat Moderation Service. Dependencies and shared workflow state belong to this instance. */
class ChatModerationService {
  /** Store dependencies and initialise this service instance. */
  constructor({
    getPool,
    env = process.env
  }) {
    this.getPool = getPool;
    this.env = env;
    this.restriction = this.restriction.bind(this);
    this.inspect = this.inspect.bind(this);
    this.cleanup = this.cleanup.bind(this);
    this.evidenceDays = Math.min(365, Math.max(7, Number(this.env.CHATGUARD_EVIDENCE_DAYS) || 90));
    this.metadataDays = Math.min(1095, Math.max(this.evidenceDays, Number(this.env.CHATGUARD_METADATA_DAYS) || 365));
    this.lastCleanup = 0;
    Object.assign(this, {
      classify,
      requestHash
    });
  }
  async restriction(db, userId, scope = "messaging", lock = false) {
    if (lock) await db.execute("SELECT id FROM users WHERE id=? FOR UPDATE", [userId]);
    const [[row]] = await db.execute(`SELECT id,scope,reason,expires_at FROM user_restrictions WHERE user_id=?
        AND scope IN (?, 'account') AND revoked_at IS NULL AND expires_at>NOW() ORDER BY expires_at DESC LIMIT 1`, [userId, scope]);
    return row || null;
  }
  async inspect(db, {
    conversationId,
    userId,
    body,
    requestId,
    acknowledged = false
  }) {
    const hash = requestHash(conversationId, userId, body, requestId);
    const restriction = await this.restriction(db, userId, "messaging", true);
    if (restriction) return {
      level: "restricted",
      blocked: true,
      message: "Messaging is temporarily restricted. View Moderation decisions to request a review.",
      hash
    };
    const result = classify(body);
    result.hash = hash;
    if (result.level === "allow") return result;
    await db.execute(`INSERT IGNORE INTO chat_moderation_logs (conversation_id,user_id,request_hash,message_body,categories,level,blocked)
        VALUES (?,?,?,?,?,?,?)`, [conversationId, userId, hash, body, JSON.stringify(result.categories), result.level, 1]);
    const [[log]] = await db.execute("SELECT id,review_status FROM chat_moderation_logs WHERE user_id=? AND request_hash=?", [userId, hash]);
    const [[count]] = await db.execute("SELECT COUNT(*) AS total FROM chat_moderation_logs WHERE user_id=? AND blocked=1 AND level IN ('block','review') AND review_status!='dismissed' AND created_at>DATE_SUB(NOW(),INTERVAL 90 DAY)", [userId]);
    if (result.level === "block" && (Number(count.total) >= 3 || /\b(?:avoid|bypass|skip)\b.{0,30}\b(?:booking|platform) fee\b/.test(normalize(body)))) {
      result.level = "review";
      await db.execute("UPDATE chat_moderation_logs SET level='review' WHERE id=? AND review_status!='dismissed'", [log.id]);
    }
    if (result.level === "warning" && acknowledged) {
      result.blocked = false;
      await db.execute("UPDATE chat_moderation_logs SET blocked=0 WHERE id=?", [log.id]);
    }
    return {
      ...result,
      incidentId: String(log.id),
      violationCount: Number(count.total)
    };
  }
  async cleanup() {
    if (Date.now() - this.lastCleanup < 3600000) return;
    await transaction(this.getPool(), async db => {
      await db.execute("UPDATE chat_moderation_logs SET message_body=NULL WHERE created_at<DATE_SUB(NOW(),INTERVAL ? DAY) AND message_body IS NOT NULL", [this.evidenceDays]);
      await db.execute("DELETE FROM chat_moderation_logs WHERE created_at<DATE_SUB(NOW(),INTERVAL ? DAY) AND review_status!='open'", [this.metadataDays]);
      await db.execute("DELETE FROM chat_message_requests WHERE created_at<DATE_SUB(NOW(),INTERVAL ? DAY)", [this.metadataDays]);
    });
    this.lastCleanup = Date.now();
  }
}


/** Compatibility factory; new code may construct ChatModerationService directly. */
function createChatModeration(...args) {
  return new ChatModerationService(...args);
}
function accountRestrictionMiddleware({
  getPool,
  moderation
}) {
  return async (req, res, next) => {
    if (!req.session?.user || req.session.user.role === "admin" || req.path.startsWith("/chatguard/appeals") || req.path.startsWith("/privacy/chatguard") || ["/logout", "/login", "/verify-email"].includes(req.path)) return next();
    try {
      if (await moderation.restriction(getPool(), req.session.user.id, "account")) return res.redirect(303, "/chatguard/appeals");
      next();
    } catch {
      res.status(503).send("Unable to verify account access. Try again shortly.");
    }
  };
}

module.exports = {
  createChatModeration,
  classify,
  normalize,
  requestHash,
  BLOCK_MESSAGE,
  accountRestrictionMiddleware,
  ChatModerationService
};
