"use strict";

/** @file HTTP handlers and route registration for customer assistant. */
const crypto = require("crypto");
const express = require("express");
const {
  rateLimit
} = require("express-rate-limit");
const {
  createCustomerAssistant,
  chatInput,
  AssistantError
} = require("../services/assistant/customer-assistant-service");
/** CustomerAssistant HTTP controller. Request data stays local to each handler. */
class CustomerAssistantController {
  /** Store shared dependencies, bind callbacks, and register this feature's routes. */
  constructor({
    getPool,
    env = process.env,
    assistant = createCustomerAssistant({
      getPool,
      env
    })
  }) {
    this.getPool = getPool;
    this.env = env;
    this.assistant = assistant;
    this.enabled = this.enabled.bind(this);
    this.useApiCustomerAssistant = this.useApiCustomerAssistant.bind(this);
    this.getApiCustomerAssistant = this.getApiCustomerAssistant.bind(this);
    this.postApiCustomerAssistant = this.postApiCustomerAssistant.bind(this);
    this.router = express.Router();
    this.limit = rateLimit({
      windowMs: 60000,
      limit: 12,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: (req, res) => res.status(429).json({
        error: "You've sent a few messages quickly. Please try again in a minute."
      })
    });
    this.inFlight = new Set();
    this.registerRoutes();
  }


  /** URL map for this feature. Keep middleware before the handlers it protects. */
  registerRoutes() {
    this.router.use("/api/customer-assistant", this.useApiCustomerAssistant);
    this.router.get("/api/customer-assistant", this.getApiCustomerAssistant);
    this.router.post("/api/customer-assistant", this.limit, this.postApiCustomerAssistant);
  }


  /** Keep the customer assistant available to guests and customer accounts. */
  enabled(req) {
    return !req.session?.user || req.session.user.role === "customer";
  }


  /** USE /api/customer-assistant. */
  useApiCustomerAssistant(req, res, next) {
    res.set("Cache-Control", "no-store");
    if (!this.enabled(req)) return res.status(403).json({
      error: "The customer assistant is available on customer accounts and public pages."
    });
    next();
  }


  /** GET /api/customer-assistant. */
  getApiCustomerAssistant(req, res) {
    req.session.assistantToken ||= crypto.randomBytes(32).toString("hex");
    res.json({
      token: req.session.assistantToken,
      mode: this.assistant.ready ? "ai" : "search"
    });
  }


  /** POST /api/customer-assistant. */
  async postApiCustomerAssistant(req, res) {
    if (typeof req.body?.token !== "string" || !req.session.assistantToken || req.body.token !== req.session.assistantToken) {
      return res.status(403).json({
        error: "This chat expired. Reload the page to start again."
      });
    }
    const key = req.ip;
    if (this.inFlight.has(key)) return res.status(429).json({
      error: "Please wait for your previous reply."
    });
    try {
      chatInput(req.body);
      this.inFlight.add(key);
      res.json(await this.assistant.reply(req.body));
    } catch (error) {
      if (error instanceof AssistantError) return res.status(error.status).json({
        error: error.message
      });
      console.error("Customer assistant lookup failed:", {
        code: error.code || error.name
      });
      res.status(503).json({
        error: "Salon information is unavailable right now. Please try again shortly or use the homepage search."
      });
    } finally {
      this.inFlight.delete(key);
    }
  }
}

module.exports = {
  CustomerAssistantController
};
