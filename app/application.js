"use strict";

/** @file Application composition and startup lifecycle. Start here to follow middleware and router order. */
const express = require("express");
const path = require("node:path");
const session = require("express-session");
const Database = require("../config/database");
const SalonUploads = require("../config/salon-uploads");
const AccessControl = require("../middleware/access-control");
const DiscoveryLocation = require("../services/discovery-location");
const {
  SESSION_IDLE_TIMEOUT_MS
} = require("../config/session");
const {
  requireLogin,
  requireAdmin,
  createSessionActivityMiddleware,
  createPasswordVersionMiddleware
} = require("../middleware/session-access");
const {
  StripeProvider
} = require("../services/payments/stripe-provider");
const {
  BookingPaymentService
} = require("../services/payments/booking-payment-service");
const {
  ChatModerationService,
  accountRestrictionMiddleware
} = require("../services/messaging/chat-moderation-service");
const {
  MailService
} = require("../services/email/mail-service");
const {
  PlatformWorker
} = require("../services/platform/platform-worker");
const {
  formToken
} = require("../middleware/platform-security");

/** Application composition: configuration, middleware order, routers, and lifecycle. */
const createAppointmentRouter = require("../routes/appointments");
const createMessagesRouter = require("../routes/messages");
const createAvailabilityRouter = require("../routes/barber-availability");
const createBarberTeamRouter = require("../routes/barber-team");
const createServiceMenuRouter = require("../routes/service-menu");
const createSalonQrRouter = require("../routes/salon-qr");
const createHomeServiceRouter = require("../routes/salon-home-service");
const createCommunityRouter = require("../routes/community");
const createAuthRouter = require("../routes/auth");
const createPasswordResetRouter = require("../routes/password-reset");
const createEmailVerificationRouter = require("../routes/email-verification");
const createAdminSalonsRouter = require("../routes/admin-salons");
const {
  createPaymentRouter,
  webhookHandler
} = require("../routes/platform-payments");
const {
  createPlatformAdminRouter,
  createChatGuardPublicRouter
} = require("../routes/platform-admin");
const createServiceCategoriesRouter = require("../routes/service-categories");
const createCategoryPublicAccessRouter = require("../routes/category-public-access");
const createDiscoveryRouter = require("../routes/discovery");
const createCustomerAssistantRouter = require("../routes/customer-assistant");
const createLiveNotificationsRouter = require("../routes/live-notifications");
const createDashboardRouter = require("../routes/dashboard");
const createAdminManagementRouter = require("../routes/admin-management");
const createSalonManagementRouter = require("../routes/salon-management");
const createPublicProfilesRouter = require("../routes/public-profiles");
const createFavouritesRouter = require("../routes/favourites");
class Application {
  constructor({
    env = process.env,
    database = new Database({
      env
    }),
    sessionStore
  } = {}) {
    this.env = env;
    this.database = database;
    this.projectRoot = path.resolve(__dirname, "..");
    this.app = express();
    this.getPool = database.getPool;
    this.access = new AccessControl({
      getPool: this.getPool
    });
    this.uploads = new SalonUploads({
      projectRoot: this.projectRoot
    });
    this.location = new DiscoveryLocation();
    this.provider = new StripeProvider(env);
    this.payments = new BookingPaymentService({
      getPool: this.getPool,
      provider: this.provider,
      env
    });
    this.moderation = new ChatModerationService({
      getPool: this.getPool,
      env
    });
    this.sessionStore = sessionStore || database.createSessionStore();
    this.health = this.health.bind(this);
    this.notFound = this.notFound.bind(this);
    this.configureViews();
    this.configureRequests();
    this.configureSessions();
    this.configureAccess();
    this.registerRoutes();
    this.app.use(this.notFound);
    this.server = null;
    this.stopWorker = null;
  }


  /** Templates and public assets are always resolved from the primary project. */
  configureViews() {
    this.app.set("view engine", "pug");
    this.app.set("views", path.join(this.projectRoot, "views"));
  }


  /** Stripe's raw-body webhook must be registered before JSON parsing. */
  configureRequests() {
    this.app.post("/webhooks/stripe", express.raw({
      type: "application/json",
      limit: "256kb"
    }), webhookHandler({
      provider: this.provider,
      payments: this.payments
    }));
    this.app.use(express.urlencoded({
      extended: true
    }));
    this.app.use(express.json());
    this.app.use(express.static(path.join(this.projectRoot, "public")));
  }


  /** Persistent sessions retain the existing cookie and idle-expiry settings. */
  configureSessions() {
    const secureCookies = this.env.NODE_ENV === "production";
    this.app.use(session({
      name: "barber.sid",
      secret: this.env.SESSION_SECRET || "development-only-change-this-secret",
      store: this.sessionStore,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookies,
        maxAge: SESSION_IDLE_TIMEOUT_MS
      }
    }));
    this.app.use(createSessionActivityMiddleware({
      idleTimeoutMs: SESSION_IDLE_TIMEOUT_MS,
      secureCookies
    }));
  }


  /** Refresh credentials and account restrictions before any feature router runs. */
  configureAccess() {
    this.app.use(createPasswordVersionMiddleware({
      getPool: this.getPool,
      secureCookies: this.env.NODE_ENV === "production"
    }));
    this.app.use((req, res, next) => {
      if (req.session?.user) res.locals.platformToken = formToken(req);
      next();
    });
    this.app.use(accountRestrictionMiddleware({
      getPool: this.getPool,
      moderation: this.moderation
    }));
  }


  /** Keep specific feature routes before public /salons/:id and the 404 handler. */
  registerRoutes() {
    const app = this.app;
    const getPool = this.getPool;
    const requireBarber = this.access.requireBarber;
    const requireOwnedSalon = this.access.requireOwnedSalon;
    const handleSalonUpload = this.uploads.handle;
    const salonUpload = this.uploads.middleware;
    const geocodeLocation = this.location.geocodeLocation;
    const calculateDistanceMiles = this.location.calculateDistanceMiles;
    const stripeProvider = this.provider;
    const bookingPayments = this.payments;
    const chatModeration = this.moderation;
    const dependencies = {
      getPool,
      requireLogin,
      requireAdmin,
      requireBarber,
      requireOwnedSalon,
      handleSalonUpload,
      salonUpload,
      bookingPayments
    };
    app.use(createCustomerAssistantRouter({
      getPool
    }));

    // Recheck approval in MySQL on every protected barber request.

    // Appointment routes live in their own router so the booking diary has one
    // source of truth for slots, collisions and status changes.
    app.use(createPaymentRouter({
      getPool,
      payments: bookingPayments,
      provider: stripeProvider,
      requireLogin
    }));
    app.use("/admin", createPlatformAdminRouter({
      getPool,
      payments: bookingPayments,
      moderation: chatModeration,
      requireAdmin
    }));
    app.use(createChatGuardPublicRouter({
      getPool,
      moderation: chatModeration,
      requireLogin
    }));
    app.use(createServiceCategoriesRouter({
      getPool
    }));
    app.use(createLiveNotificationsRouter({
      getPool,
      requireLogin,
      requireBarber
    }));
    app.use(createCategoryPublicAccessRouter({
      getPool
    }));
    app.use(createAppointmentRouter({
      getPool,
      requireLogin,
      requireBarber,
      payments: bookingPayments
    }));
    app.use("/messages", createMessagesRouter({
      getPool,
      requireLogin,
      moderation: chatModeration
    }));
    app.use(createAvailabilityRouter({
      getPool,
      requireBarber
    }));
    app.use(createHomeServiceRouter({
      getPool,
      requireBarber
    }));
    app.use(createCommunityRouter({
      getPool,
      requireLogin
    }));
    app.use(createDiscoveryRouter({
      getPool,
      geocodeLocation,
      calculateDistanceMiles
    }));
    app.get("/api/health", this.health);
    app.use(createEmailVerificationRouter({
      getPool,
      secureCookies: this.env.NODE_ENV === "production"
    }));
    app.use(createPasswordResetRouter({
      getPool,
      secureCookies: this.env.NODE_ENV === "production"
    }));
    app.use(createAuthRouter({
      getPool,
      secureCookies: this.env.NODE_ENV === "production"
    }));
    app.use(createDashboardRouter(dependencies));
    app.use(createFavouritesRouter({ getPool }));
    app.use(createAdminSalonsRouter({
      getPool
    }));
    app.use(createAdminManagementRouter(dependencies));
    app.use(createSalonManagementRouter(dependencies));
    app.use(createBarberTeamRouter({
      getPool,
      requireBarber,
      upload: handleSalonUpload(salonUpload.single('barber_image'))
    }));
    app.use(createServiceMenuRouter({
      getPool,
      requireBarber
    }));
    app.use(createSalonQrRouter({
      getPool,
      requireBarber
    }));

    // Show services for a salon owned by the logged-in owner.
    app.use(createPublicProfilesRouter(dependencies));
  }
  health(req, res) {
    return res.json({
      status: "ok",
      app: "barber-platform"
    });
  }
  notFound(req, res) {
    return res.status(404).render("404", {
      title: "Page not found"
    });
  }


  /** Start one HTTP server and one background worker for this application instance. */
  start(port = this.env.PORT || 3000) {
    if (this.server) return this.server;
    this.stopWorker = new PlatformWorker({
      getPool: this.getPool,
      payments: this.payments,
      moderation: this.moderation,
      mailer: new MailService()
    }).start();
    this.server = this.app.listen(port, () => console.log("Barber Finder running at http://localhost:" + this.server.address().port));
    return this.server;
  }


  /** Stop background polling and close resources when a preview or test ends. */
  async close() {
    if (this.stopWorker) this.stopWorker();
    if (this.server) await new Promise(resolve => {
      this.server.close(resolve);
      this.server.closeIdleConnections();
    });
    await this.database.close();
    this.stopWorker = null;
    this.server = null;
  }
}

module.exports = Application;
