"use strict";

/** @file HTTP handlers and route registration for community. */
const crypto = require("crypto");
const express = require("express");
const {
  rateLimit
} = require("express-rate-limit");
const {
  requireLogin: defaultRequireLogin
} = require("../middleware/session-access");
const forum = require("../services/community/forum-service");
/** Community HTTP controller. Request data stays local to each handler. */
class CommunityController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    requireLogin = defaultRequireLogin,
    writeLimiter
  } = {}) {
    this.getPool = getPool;
    this.writeLimiter = writeLimiter;
    this.requireLogin = requireLogin;
    this.token = this.token.bind(this);
    this.csrf = this.csrf.bind(this);
    this.asyncRoute = this.asyncRoute.bind(this);
    this.postId = this.postId.bind(this);
    this.detail = this.detail.bind(this);
    this.form = this.form.bind(this);
    this.validPost = this.validPost.bind(this);
    this.editablePost = this.editablePost.bind(this);
    this.commentReturn = this.commentReturn.bind(this);
    this.comment = this.comment.bind(this);
    this.useForum = this.useForum.bind(this);
    this.getAbout = this.getAbout.bind(this);
    this.getForum = this.getForum.bind(this);
    this.getForumNew = this.getForumNew.bind(this);
    this.postForumPosts = this.postForumPosts.bind(this);
    this.getForumByPostIdEdit = this.getForumByPostIdEdit.bind(this);
    this.postForumByPostIdEdit = this.postForumByPostIdEdit.bind(this);
    this.postForumByPostIdDelete = this.postForumByPostIdDelete.bind(this);
    this.postForumByPostIdComments = this.postForumByPostIdComments.bind(this);
    this.postForumByPostIdLike = this.postForumByPostIdLike.bind(this);
    this.postForumByPostIdCommentsByCommentIdLike = this.postForumByPostIdCommentsByCommentIdLike.bind(this);
    this.postForumByPostIdCommentsByCommentIdDelete = this.postForumByPostIdCommentsByCommentIdDelete.bind(this);
    this.getForumByPostId = this.getForumByPostId.bind(this);
    this.router = express.Router();
    this.limit = this.writeLimiter || rateLimit({
      windowMs: 60000,
      limit: 30,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      keyGenerator: req => String(req.session.user.id),
      message: "You're posting quickly. Please wait a minute before trying again."
    });
    this.write = [this.requireLogin, this.csrf, this.limit];
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use("/forum", this.useForum);
    this.router.get("/about", this.getAbout);
    this.router.get("/forum", this.asyncRoute(this.getForum));
    this.router.get("/forum/new", this.requireLogin, this.asyncRoute(this.getForumNew));
    this.router.post("/forum/posts", ...this.write, this.asyncRoute(this.postForumPosts));
    this.router.get("/forum/:postId/edit", this.requireLogin, this.asyncRoute(this.getForumByPostIdEdit));
    this.router.post("/forum/:postId/edit", ...this.write, this.asyncRoute(this.postForumByPostIdEdit));
    this.router.post("/forum/:postId/delete", ...this.write, this.asyncRoute(this.postForumByPostIdDelete));
    this.router.post("/forum/:postId/comments", ...this.write, this.asyncRoute(this.postForumByPostIdComments));
    this.router.post("/forum/:postId/like", ...this.write, this.asyncRoute(this.postForumByPostIdLike));
    this.router.post("/forum/:postId/comments/:commentId/like", ...this.write, this.asyncRoute(this.postForumByPostIdCommentsByCommentIdLike));
    this.router.post("/forum/:postId/comments/:commentId/delete", ...this.write, this.asyncRoute(this.postForumByPostIdCommentsByCommentIdDelete));
    this.router.get("/forum/:postId", this.asyncRoute(this.getForumByPostId));
  }


  /** Create or reuse the signed-in member's discussion form token. */
  token(req) {
    if (!req.session?.user) return null;
    return req.session.forumToken ||= crypto.randomBytes(32).toString("hex");
  }


  /** Reject writes whose form token does not match the current session. */
  csrf(req, res, next) {
    if (!req.session.forumToken || typeof req.body.forum_token !== "string" || req.body.forum_token !== req.session.forumToken) {
      return res.status(403).send("Your discussion form has expired. Reload the page and try again.");
    }
    next();
  }


  /** Convert forum domain errors into an accessible error page without leaking database details. */
  asyncRoute(handler) {
    return async (req, res) => {
      try {
        return await handler(req, res);
      } catch (error) {
        if (!(error instanceof forum.ForumError)) console.error("Community forum error:", {
          code: error.code
        });
        const status = error instanceof forum.ForumError ? error.status : 503;
        return res.status(status).render("community-error", {
          user: req.session?.user,
          activeNav: "forum",
          title: "Community forum",
          error: error instanceof forum.ForumError ? error.message : "The forum is temporarily unavailable. Please try again shortly."
        });
      }
    };
  }


  /** Parse the requested discussion ID and reject malformed or missing IDs. */
  postId(req) {
    const value = forum.id(req.params.postId);
    if (!value) throw new forum.ForumError("This discussion could not be found.", 404);
    return value;
  }


  /** Load the discussion, paged replies, and any submitted comment feedback. */
  async detail(req, res, {
    status = 200,
    error = null,
    commentBody = ""
  } = {}) {
    const post = await forum.loadPost(this.getPool(), this.postId(req), req.session?.user);
    const replies = await forum.loadComments(this.getPool(), post, forum.page(req.query.comments_page), req.session?.user);
    return res.status(status).render("forum-post", {
      title: post.title + " | Community",
      user: req.session?.user,
      activeNav: "forum",
      forumToken: this.token(req),
      post,
      replies,
      error,
      commentBody
    });
  }


  /** Load form options and preserve entered values when a discussion cannot be saved. */
  async form(req, res, {
    post = null,
    submitted = null,
    status = 200,
    error = null
  } = {}) {
    const salons = await forum.activeSalons(this.getPool());
    return res.status(status).render("forum-form", {
      title: post ? "Edit discussion" : "Start a discussion",
      user: req.session.user,
      activeNav: "forum",
      forumToken: this.token(req),
      categories: forum.CATEGORIES,
      salons,
      post,
      error,
      form: submitted || (post ? {
        title: post.title,
        body: post.body,
        category: post.category,
        salon_id: post.salon_id
      } : {
        category: "website"
      })
    });
  }


  /** Validate a discussion and verify that its optional salon is publicly available. */
  async validPost(req) {
    const input = forum.postInput(req.body);
    if (input.salonId) {
      const [[salon]] = await this.getPool().execute("SELECT id FROM salons WHERE id = ? AND status = 'active'", [input.salonId]);
      if (!salon) throw new forum.ForumError("Choose a salon that is currently listed.");
    }
    return input;
  }


  /** Load a discussion only when the current member is its author. */
  async editablePost(req) {
    const post = await forum.loadPost(this.getPool(), this.postId(req), req.session.user);
    if (!post.canEdit) throw new forum.ForumError("You can only edit discussions you wrote.", 403);
    return post;
  }


  /** Build the return link to the correct reply page and comment anchor. */
  commentReturn(req, commentId) {
    return `/forum/${this.postId(req)}?comments_page=${forum.page(req.body.comments_page)}#${commentId ? "comment-" + commentId : "comments"}`;
  }
  async comment(req) {
    const commentId = forum.id(req.params.commentId);
    if (!commentId) throw new forum.ForumError("This comment could not be found.", 404);
    const [[row]] = await this.getPool().execute("SELECT id, author_id FROM forum_comments WHERE id = ? AND post_id = ?", [commentId, this.postId(req)]);
    if (!row) throw new forum.ForumError("This comment could not be found.", 404);
    return row;
  }


  /** USE /forum. */
  useForum(req, res, next) {
    res.set("Cache-Control", "no-store");
    next();
  }


  /** GET /about. */
  getAbout(req, res) {
    return res.render("about", {
      title: "About Us | Barber Finder",
      user: req.session?.user,
      activeNav: "about"
    });
  }


  /** GET /forum. */
  async getForum(req, res) {
    const state = forum.filters(req.query),
      feed = await forum.listPosts(this.getPool(), state, req.session?.user);
    const salons = await forum.activeSalons(this.getPool());
    return res.render("forum", {
      title: "Community forum | Barber Finder",
      user: req.session?.user,
      activeNav: "forum",
      categories: forum.CATEGORIES,
      state: {
        ...state,
        page: feed.page
      },
      feed,
      salons,
      forumUrl: forum.forumUrl
    });
  }


  /** GET /forum/new. */
  getForumNew(req, res) {
    return this.form(req, res);
  }


  /** POST /forum/posts. */
  async postForumPosts(req, res) {
    let input;
    try {
      input = await this.validPost(req);
    } catch (error) {
      if (!(error instanceof forum.ForumError)) throw error;
      return this.form(req, res, {
        submitted: req.body,
        status: error.status,
        error: error.message
      });
    }
    const [result] = await this.getPool().execute("INSERT INTO forum_posts (author_id, category, salon_id, title, body) VALUES (?, ?, ?, ?, ?)", [req.session.user.id, input.category, input.salonId, input.title, input.body]);
    return res.redirect(`/forum/${result.insertId}`);
  }


  /** GET /forum/:postId/edit. */
  async getForumByPostIdEdit(req, res) {
    return this.form(req, res, {
      post: await this.editablePost(req)
    });
  }


  /** POST /forum/:postId/edit. */
  async postForumByPostIdEdit(req, res) {
    const post = await this.editablePost(req);
    let input;
    try {
      input = await this.validPost(req);
    } catch (error) {
      if (!(error instanceof forum.ForumError)) throw error;
      return this.form(req, res, {
        post,
        submitted: req.body,
        status: error.status,
        error: error.message
      });
    }
    const [result] = await this.getPool().execute("UPDATE forum_posts SET category = ?, salon_id = ?, title = ?, body = ? WHERE id = ? AND author_id = ?", [input.category, input.salonId, input.title, input.body, post.id, req.session.user.id]);
    if (!result.affectedRows) throw new forum.ForumError("This discussion could not be found.", 404);
    return res.redirect(`/forum/${post.id}`);
  }


  /** POST /forum/:postId/delete. */
  async postForumByPostIdDelete(req, res) {
    const [result] = await this.getPool().execute("DELETE FROM forum_posts WHERE id = ? AND (author_id = ? OR ? = 1)", [this.postId(req), req.session.user.id, req.session.user.role === "admin" ? 1 : 0]);
    if (!result.affectedRows) throw new forum.ForumError("You can only remove your own discussions. Administrators can remove any discussion.", 403);
    return res.redirect("/forum");
  }


  /** POST /forum/:postId/comments. */
  async postForumByPostIdComments(req, res) {
    const post = await forum.loadPost(this.getPool(), this.postId(req), req.session.user);
    let body;
    try {
      body = forum.text(req.body.body, "comment", 1, 3000);
    } catch (error) {
      if (!(error instanceof forum.ForumError)) throw error;
      return this.detail(req, res, {
        status: error.status,
        error: error.message,
        commentBody: typeof req.body.body === "string" ? req.body.body : ""
      });
    }
    const [result] = await this.getPool().execute("INSERT INTO forum_comments (post_id, author_id, body) VALUES (?, ?, ?)", [post.id, req.session.user.id, body]);
    const [[count]] = await this.getPool().execute("SELECT COUNT(*) AS total FROM forum_comments WHERE post_id = ?", [post.id]);
    return res.redirect(`/forum/${post.id}?comments_page=${Math.max(1, Math.ceil(Number(count.total) / forum.COMMENTS_PER_PAGE))}#comment-${result.insertId}`);
  }


  /** POST /forum/:postId/like. */
  async postForumByPostIdLike(req, res) {
    const post = await forum.loadPost(this.getPool(), this.postId(req), req.session.user);
    if (!["0", "1"].includes(req.body.liked)) throw new forum.ForumError("Choose a valid like action.");
    if (req.body.liked === "1") {
      await this.getPool().execute("INSERT INTO forum_post_likes (post_id, user_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)", [post.id, req.session.user.id]);
    } else await this.getPool().execute("DELETE FROM forum_post_likes WHERE post_id = ? AND user_id = ?", [post.id, req.session.user.id]);
    return res.redirect(`/forum/${post.id}#discussion`);
  }


  /** POST /forum/:postId/comments/:commentId/like. */
  async postForumByPostIdCommentsByCommentIdLike(req, res) {
    const row = await this.comment(req),
      returnUrl = this.commentReturn(req, row.id);
    if (!["0", "1"].includes(req.body.liked)) throw new forum.ForumError("Choose a valid like action.");
    if (req.body.liked === "1") {
      await this.getPool().execute("INSERT INTO forum_comment_likes (comment_id, user_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)", [row.id, req.session.user.id]);
    } else await this.getPool().execute("DELETE FROM forum_comment_likes WHERE comment_id = ? AND user_id = ?", [row.id, req.session.user.id]);
    return res.redirect(returnUrl);
  }


  /** POST /forum/:postId/comments/:commentId/delete. */
  async postForumByPostIdCommentsByCommentIdDelete(req, res) {
    const row = await this.comment(req),
      returnUrl = this.commentReturn(req);
    const [result] = await this.getPool().execute("DELETE FROM forum_comments WHERE id = ? AND post_id = ? AND (author_id = ? OR ? = 1)", [row.id, this.postId(req), req.session.user.id, req.session.user.role === "admin" ? 1 : 0]);
    if (!result.affectedRows) throw new forum.ForumError("You can only remove your own comments. Administrators can remove any comment.", 403);
    return res.redirect(returnUrl);
  }


  /** GET /forum/:postId. */
  getForumByPostId(req, res) {
    return this.detail(req, res);
  }
}

module.exports = {
  CommunityController
};
