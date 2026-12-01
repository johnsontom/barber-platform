# Barber Finder code guide

Start with [server.js](../server.js), then follow
[Application](../app/application.js). The entry point loads `.env`, sets the
London appointment time zone, and starts the application. `Application` shows
the configuration, middleware order, route mounts, and background worker.

For a worked example, follow [adding FavouriteSalon](ADDING_AN_ENTITY.md): save a
salon, trace its POST request, and load the resulting entity on a GET page.

## Folder map

| Folder | Responsibility |
| --- | --- |
| `app/` | Compose the Express application and manage startup and shutdown. |
| `config/` | Database, sessions, and image-upload configuration. |
| `middleware/` | Authentication, ownership, account restrictions, and form protection. |
| `models/` | Entity classes grouped by business area, including relation and event entities. |
| `repositories/` | Parameterised entity reads and MySQL row-to-entity mapping. |
| `controllers/` | Named request handlers, form responses, and feature route registration. |
| `routes/` | Small factories that return a controller's Express router. |
| `services/` | Business workflows and external providers, grouped by feature. |
| `utils/` | Small reusable calculations, paging, and link formatting. |
| `views/` | Pug pages, reusable partials, and view mixins. |
| `public/js/` | Browser interaction code, with a file summary for each feature. |
| `public/css/` | Feature stylesheets. |
| `database/` | SQL schema, seeds, and migrations. |
| `scripts/` | Local checks, migrations, diagnostics, and preview commands. |
| `test/` | Behaviour tests and isolated MySQL integration tests. |
| `lib/` | Compatibility imports pointing to the maintained feature modules. |

## Find a feature

| Feature | Controller | Business code |
| --- | --- | --- |
| Homepage and salon discovery | [IndexController](../controllers/index-controller.js) | `services/discovery-location.js`, `services/salons/category-service.js` |
| Login and logout | [LoginController](../controllers/login-controller.js) | `models/users/user.js`, `repositories/user-repository.js` |
| Favourite salons | [FavouritesController](../controllers/favourites-controller.js) | `models/salons/favourite-salon.js`, `repositories/favourite-salon-repository.js` |
| Registration and verification | [EmailVerificationController](../controllers/email-verification-controller.js) | `services/users/email-verification-service.js` |
| Password recovery | [PasswordResetController](../controllers/password-reset-controller.js) | `services/users/password-reset-service.js`, `services/email/mail-service.js` |
| Customer and owner dashboard | [DashboardController](../controllers/dashboard-controller.js) | `services/admin/salon-report-service.js`, `utils/customer-appointment-pagination.js` |
| Bookings and appointment diary | [AppointmentController](../controllers/appointments-controller.js) | `services/bookings/`, `models/bookings/appointment.js` |
| Staff shifts and days off | [AvailabilityController](../controllers/barber-availability-controller.js) | `services/availability/`, `models/availability/` |
| Staff profiles and treatment assignments | [BarberTeamController](../controllers/barber-team-controller.js) | `services/salons/barber-service.js`, `models/salons/` |
| Salon edits, images, and treatment menus | [SalonManagementController](../controllers/salon-management-controller.js) | `config/salon-uploads.js`, `services/salons/` |
| Home-service settings | [HomeServiceController](../controllers/salon-home-service-controller.js) | `services/salons/home-service-settings.js` |
| Public salon and staff profiles and reviews | [PublicProfilesController](../controllers/public-profiles-controller.js) | `models/salons/`, `models/reviews/` |
| Private messages and ChatGuard | [MessagesController](../controllers/messages-controller.js) | `services/messaging/`, `models/messaging/` |
| Forum discussions and replies | [CommunityController](../controllers/community-controller.js) | `services/community/forum-service.js`, `models/community/` |
| Platform payments and refunds | [PaymentController](../controllers/platform-payments-controller.js) | `services/payments/`, `models/payments/` |
| Administrator records and analytics | [AdminSalonsController](../controllers/admin-salons-controller.js), [AdminManagementController](../controllers/admin-management-controller.js) | `services/admin/` |
| Platform administration and moderation appeals | [PlatformAdminController and ChatGuardController](../controllers/platform-admin-controller.js) | `services/payments/`, `services/messaging/` |
| Unread appointment and message changes | [LiveNotificationsController](../controllers/live-notifications-controller.js) | `services/notifications/`, `models/notifications/` |
| Salon QR codes | [SalonQrController](../controllers/salon-qr-controller.js) | `services/salons/salon-qr-service.js` |
| Customer assistant | [CustomerAssistantController](../controllers/customer-assistant-controller.js) | `services/assistant/` |

The complete URL-to-handler list is in [ROUTES.md](ROUTES.md).
The complete entity list is in [ENTITIES.md](ENTITIES.md).

## Object-oriented conventions

Entity classes inherit from [Entity](../models/entity.js). Each declares its SQL
table, primary key, and columns, and owns relevant behaviours such as checking
a saved account role, determining salon ownership, or building an appointment
card. `User.fromRow()` creates a `Customer`, `SalonOwner`, or `Administrator`
according to the saved database role.

[Database](../config/database.js) creates an
[EntityConnection](../repositories/entity-connection.js). It uses MySQL's original
table metadata to hydrate records into the appropriate entity. Joined projection
fields remain available; write packets and aggregate-only results retain their
normal shapes. SQL names remain in `snake_case` for existing queries and Pug
templates. Use `toRecord()` for an ordinary object and `toJSON()` for responses.
Account JSON and sessions omit password hashes; token JSON omits token hashes.

Controllers receive dependencies through their constructors. They bind callback
methods to preserve `this`, and their `registerRoutes()` methods show the URL map.
Keep request bodies, the current user, and transaction connections local to the
handler. Store only deliberately shared state on a service instance, such as the
worker's busy flag or the moderation cleanup timestamp.

Payments, routing, mail, account tokens, moderation, the assistant, and the
background worker also have service classes. Pure validation and formatting
helpers remain functions. Existing `create...` factories construct the service
classes and keep earlier callers working.

## Make and check a change

1. Find its URL in `ROUTES.md` and open the linked controller method.
2. Change entity behaviour in `models/` or business orchestration in the feature's `services/` folder.
3. Change markup in `views/`, interaction in `public/js/`, and styles in `public/css/`.
4. Run the relevant behaviour tests, then `npm.cmd test` and `npm.cmd run check`.
5. For database mapping, run `npm.cmd run test:entities:mysql` with local MySQL running.

Run the development server with `npm.cmd run dev` from
`C:\Users\user\Documents\barber-finder original`. The original refactor requires no
database migration. The FavouriteSalon example adds a table with
`npm.cmd run db:migrate:favourites`. Publishing remains a separate user-selected
copy operation.

The pre-refactor source backup is at
`C:\Users\user\Documents\barber-finder-refactor-backups\2026-11-24T15-50-31-214Z`.
