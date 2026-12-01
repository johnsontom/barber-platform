"use strict";

const express = require("express");
const LoginController = require("../controllers/login-controller");
const {
  ADMIN_LOGIN_PATH,
  requireLogin
} = require("../lib/auth");
const {
  emailVerificationEnabled
} = require("../lib/email-verification");
function createAuthRouter({
  getPool,
  secureCookies = false,
  verificationEnabled = emailVerificationEnabled()
}) {
  const router = express.Router();
  const controllers = [{
    path: "/login",
    view: "login",
    title: "Login | Barber Finder",
    roles: ["customer", "barber"]
  }, {
    path: ADMIN_LOGIN_PATH,
    view: "admin-login",
    title: "Administrator Login | Barber Finder",
    roles: ["admin"]
  }].map(portal => new LoginController({
    getPool,
    portal,
    secureCookies,
    verificationEnabled
  }));
  for (const controller of controllers) {
    const headers = controller.headers.bind(controller);
    router.get(controller.portal.path, headers, controller.show.bind(controller));
    router.post(controller.portal.path, headers, controller.authenticate.bind(controller));
  }
  const publicLogin = controllers[0];
  router.post("/logout", requireLogin, publicLogin.logout.bind(publicLogin));
  return router;
}

module.exports = createAuthRouter;
