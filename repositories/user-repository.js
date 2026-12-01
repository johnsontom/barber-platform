"use strict";

const EntityRepository = require("./entity-repository");
const User = require("../models/users/user");

/** Account queries needed by authentication, independent of the HTTP portal. */
class UserRepository extends EntityRepository {
  constructor({
    getPool
  }) {
    super({
      getPool,
      Model: User
    });
  }
  async findByEmail(email) {
    const rows = await this.select(`SELECT id, full_name, email, password_hash, password_version, role, approval_status, email_verification_required, email_verified_at
       FROM users WHERE email = ? LIMIT 1`, [email]);
    return rows[0] || null;
  }
}

module.exports = UserRepository;
