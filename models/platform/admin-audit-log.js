"use strict";

const Entity = require("../entity");
/** An administrator action recorded for traceability. Database table: admin_audit_logs. */
class AdminAuditLog extends Entity {
  static table = "admin_audit_logs";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "actor_id", "action", "entity_type", "entity_id", "reason", "created_at"]);
  describes(entityType, entityId) {
    return this.entity_type === entityType && String(this.entity_id) === String(entityId);
  }
}

module.exports = AdminAuditLog;
