"use strict";

/** @file Discussion validation, public feeds, reply paging, and member permissions. */
const ForumPost = require("../../models/community/forum-post");
const CATEGORIES = Object.freeze([{
  value: "website",
  label: "Website",
  description: "Feedback and questions about Barber Finder."
}, {
  value: "salons",
  label: "Salons",
  description: "Experiences, recommendations and conversations about salons."
}, {
  value: "ideas",
  label: "New ideas",
  description: "Suggestions for what we should build next."
}]);
const POSTS_PER_PAGE = 15;
const COMMENTS_PER_PAGE = 30;
class ForumError extends Error {
  /** Attach an HTTP status to a domain validation error. */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function id(value) {
  if (!["string", "number"].includes(typeof value)) return null;
  return /^(?:[1-9]\d{0,9})$/.test(String(value)) && Number(value) <= 4294967295 ? Number(value) : null;
}
function page(value) {
  if (value === undefined || value === "") return 1;
  if (typeof value !== "string" || !/^[1-9]\d{0,5}$/.test(value)) throw new ForumError("Choose a valid page.");
  return Number(value);
}
function text(value, label, min, max) {
  if (typeof value !== "string" || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new ForumError(`Enter a valid ${label}.`);
  const clean = value.trim().replace(/\r\n?/g, "\n");
  if (clean.length < min || clean.length > max) throw new ForumError(`The ${label} must be ${min} to ${max} characters.`);
  return clean;
}
function postInput(body) {
  const title = text(body.title, "discussion title", 3, 160);
  const content = text(body.body, "discussion", 10, 10000);
  if (!CATEGORIES.some(category => category.value === body.category)) throw new ForumError("Choose a discussion category.");
  const salonId = body.salon_id === undefined || body.salon_id === "" ? null : id(body.salon_id);
  if (body.salon_id !== undefined && body.salon_id !== "" && !salonId) throw new ForumError("Choose a valid salon.");
  if (salonId && body.category !== "salons") throw new ForumError("A related salon can be selected for salon discussions.");
  return {
    title,
    body: content,
    category: body.category,
    salonId
  };
}
function filters(query = {}) {
  const category = query.category || "";
  if (typeof category !== "string" || category && !CATEGORIES.some(item => item.value === category)) throw new ForumError("Choose a valid discussion category.");
  const q = query.q === undefined || query.q === "" ? "" : text(query.q, "search", 1, 120);
  const sort = query.sort || "latest";
  if (!["latest", "popular"].includes(sort)) throw new ForumError("Choose a valid discussion order.");
  const salonId = query.salon_id === undefined || query.salon_id === "" ? null : id(query.salon_id);
  if (query.salon_id !== undefined && query.salon_id !== "" && !salonId) throw new ForumError("Choose a valid salon.");
  return {
    category,
    q,
    sort,
    salonId,
    page: page(query.page)
  };
}
function forumUrl(state = {}, changes = {}) {
  const combined = {
      ...state,
      ...changes
    },
    params = new URLSearchParams();
  for (const key of ["category", "q", "sort", "page"]) {
    if (combined[key] && !(key === "page" && Number(combined[key]) === 1) && !(key === "sort" && combined[key] === "latest")) params.set(key, combined[key]);
  }
  if (combined.salonId) params.set("salon_id", combined.salonId);
  return "/forum" + (params.size ? "?" + params.toString() : "");
}
const categoryLabel = value => CATEGORIES.find(item => item.value === value)?.label || "Discussion";
function decorate(row, user) {
  const post = ForumPost.fromRow(row);
  const created = new Date(row.created_at);
  return {
    ...row,
    categoryLabel: categoryLabel(row.category),
    authorInitials: (row.author_name || "Member").split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join(""),
    dateLabel: Number.isNaN(created.getTime()) ? "" : created.toLocaleString("en-GB", {
      dateStyle: "medium",
      timeStyle: "short"
    }),
    createdIso: Number.isNaN(created.getTime()) ? "" : created.toISOString(),
    like_count: Number(row.like_count || 0),
    comment_count: Number(row.comment_count || 0),
    liked: Boolean(Number(row.liked)),
    canEdit: post.canEdit(user),
    canDelete: post.canDelete(user),
    preview: String(row.body).replace(/\s+/g, " ").slice(0, 220) + (row.body.length > 220 ? "…" : "")
  };
}
const POST_SELECT = `SELECT p.*, u.full_name AS author_name, s.name AS salon_name,
  (SELECT COUNT(*) FROM forum_post_likes pl WHERE pl.post_id = p.id) AS like_count,
  (SELECT COUNT(*) FROM forum_comments c WHERE c.post_id = p.id) AS comment_count,
  EXISTS(SELECT 1 FROM forum_post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked
  FROM forum_posts p JOIN users u ON u.id = p.author_id
  LEFT JOIN salons s ON s.id = p.salon_id AND s.status = 'active'`;
async function listPosts(db, state, user) {
  const conditions = ["1 = 1"],
    values = [];
  if (state.category) {
    conditions.push("p.category = ?");
    values.push(state.category);
  }
  if (state.salonId) {
    conditions.push("p.salon_id = ?");
    values.push(state.salonId);
  }
  if (state.q) {
    const term = "%" + state.q.replace(/[=%_]/g, character => "=" + character) + "%";
    conditions.push("(p.title LIKE ? ESCAPE '=' OR p.body LIKE ? ESCAPE '=')");
    values.push(term, term);
  }
  const where = `WHERE ${conditions.join(" AND ")}`;
  const [[count]] = await db.execute(`SELECT COUNT(*) AS total FROM forum_posts p ${where}`, values);
  const total = Number(count.total),
    pages = Math.max(1, Math.ceil(total / POSTS_PER_PAGE)),
    currentPage = Math.min(state.page, pages);
  const order = state.sort === "popular" ? "like_count DESC, p.created_at DESC, p.id DESC" : "p.created_at DESC, p.id DESC";
  const [rows] = await db.execute(`${POST_SELECT} ${where} ORDER BY ${order} LIMIT ? OFFSET ?`, [user?.id || 0, ...values, POSTS_PER_PAGE, (currentPage - 1) * POSTS_PER_PAGE]);
  return {
    posts: rows.map(row => decorate(row, user)),
    total,
    pages,
    page: currentPage
  };
}
async function loadPost(db, postId, user) {
  const [[row]] = await db.execute(`${POST_SELECT} WHERE p.id = ?`, [user?.id || 0, postId]);
  if (!row) throw new ForumError("This discussion could not be found.", 404);
  return decorate(row, user);
}
async function loadComments(db, post, requestedPage, user) {
  const pages = Math.max(1, Math.ceil(post.comment_count / COMMENTS_PER_PAGE)),
    currentPage = Math.min(requestedPage, pages);
  const [rows] = await db.execute(`SELECT c.*, u.full_name AS author_name,
    (SELECT COUNT(*) FROM forum_comment_likes cl WHERE cl.comment_id = c.id) AS like_count,
    EXISTS(SELECT 1 FROM forum_comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = ?) AS liked
    FROM forum_comments c JOIN users u ON u.id = c.author_id WHERE c.post_id = ?
    ORDER BY c.created_at, c.id LIMIT ? OFFSET ?`, [user?.id || 0, post.id, COMMENTS_PER_PAGE, (currentPage - 1) * COMMENTS_PER_PAGE]);
  return {
    comments: rows.map(row => decorate(row, user)),
    pages,
    page: currentPage
  };
}
async function activeSalons(db) {
  const [salons] = await db.execute("SELECT id, name, city FROM salons WHERE status = 'active' ORDER BY name, id");
  return salons;
}

module.exports = {
  CATEGORIES,
  POSTS_PER_PAGE,
  COMMENTS_PER_PAGE,
  ForumError,
  id,
  page,
  text,
  postInput,
  filters,
  forumUrl,
  listPosts,
  loadPost,
  loadComments,
  activeSalons
};
