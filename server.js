"use strict";

// Entry point: load local configuration before importing any application services.
require("dotenv").config();

// MySQL appointments use local wall-clock values throughout booking and routing.
process.env.TZ = process.env.APP_TIME_ZONE || "Europe/London";
const Application = require("./app/application");
const application = new Application();
application.start();
