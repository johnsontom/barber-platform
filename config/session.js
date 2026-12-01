"use strict";

// One idle timeout is shared by the session cookie and activity middleware.
/** @file Shared cookie and inactivity timeout settings. */
const SESSION_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
module.exports = {
  SESSION_IDLE_TIMEOUT_MS
};
