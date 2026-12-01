"use strict";

const Entity = require("../entity");
/** A retryable background refund or notification job. Database table: platform_jobs. */
class PlatformJob extends Entity {
  static table = "platform_jobs";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "job_key", "kind", "payload", "status", "attempts", "run_after", "lease_until", "lease_token", "failure_code", "created_at"]);
  isComplete() {
    return this.status === "done";
  }
}

module.exports = PlatformJob;
