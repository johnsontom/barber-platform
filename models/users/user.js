"use strict";

const Entity = require("../entity");
/** A customer, salon owner, or administrator account. Database table: users. */
class User extends Entity {
  static table = "users";
  static primaryKey = Object.freeze(["id"]);
  static columns = Object.freeze(["id", "full_name", "email", "password_hash", "password_version", "role", "approval_status", "email_verification_required", "email_verified_at", "created_at"]);

  /** Use the database role, never a role submitted by a login form. */
  canUsePortal(allowedRoles) {
    return allowedRoles.includes(this.role);
  }
  isAdministrator() {
    return this.role === "admin";
  }
  isApprovedOwner() {
    return this.role === "barber" && this.approval_status === "approved";
  }
  needsEmailVerification(enabled = true) {
    return enabled && ["customer", "barber"].includes(this.role) && Number(this.email_verification_required) === 1 && !this.email_verified_at;
  }

  /** Only these account fields are written to the authenticated session. */
  toSession(verificationEnabled = true) {
    return {
      id: this.id,
      fullName: this.full_name,
      email: this.email,
      role: this.role,
      approvalStatus: this.approval_status,
      passwordVersion: Number(this.password_version) || 0,
      emailVerificationRequired: verificationEnabled && Number(this.email_verification_required) === 1,
      emailVerified: Boolean(this.email_verified_at)
    };
  }
  toJSON() {
    const record = this.toRecord();
    delete record.password_hash;
    return record;
  }
  static fromRow(record) {
    if (record instanceof User) return record;
    const accounts = {
      customer: Customer,
      barber: SalonOwner,
      admin: Administrator
    };
    const Account = Object.hasOwn(accounts, record.role) ? accounts[record.role] : User;
    return new Account(record);
  }
}


/** The public customer account type. Role assignment remains a registration concern. */
class Customer extends User {}

/** A salon owner account; approval is rechecked by the access middleware. */
class SalonOwner extends User {}

/** A platform administrator account admitted only by the administrator portal. */
class Administrator extends User {}

module.exports = User;
module.exports.Customer = Customer;
module.exports.SalonOwner = SalonOwner;
module.exports.Administrator = Administrator;
