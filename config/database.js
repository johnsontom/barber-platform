"use strict";

/** @file MySQL configuration, entity-aware pool access, and persistent session storage. */
const mysql = require("mysql2/promise");
const session = require("express-session");
const MySQLStore = require("express-mysql-session")(session);
const EntityConnection = require("../repositories/entity-connection");
const EntityRepository = require("../repositories/entity-repository");

/** Own the lazy MySQL pool and the persistent Express session store. */
class Database {
  constructor({
    env = process.env,
    createPool = mysql.createPool
  } = {}) {
    this.options = {
      host: env.DB_HOST || "127.0.0.1",
      port: Number(env.DB_PORT || 3306),
      user: env.DB_USER || "root",
      password: env.DB_PASSWORD || "",
      database: env.DB_NAME || "barber_platform"
    };
    this.createPool = createPool;
    this.pool = null;
    this.sessionStore = null;
    this.getPool = this.getPool.bind(this);
  }


  /** Open one shared pool on first use and map records into their entity classes. */
  getPool() {
    if (!this.pool) {
      this.pool = new EntityConnection(this.createPool({
        ...this.options,
        waitForConnections: true,
        connectionLimit: 10,
        queueLimit: 0
      }));
    }
    return this.pool;
  }
  createSessionStore() {
    if (!this.sessionStore) this.sessionStore = new MySQLStore({
      ...this.options,
      createDatabaseTable: true
    });
    return this.sessionStore;
  }
  repository(Model) {
    return new EntityRepository({
      getPool: this.getPool,
      Model
    });
  }
  async close() {
    if (this.sessionStore) await this.sessionStore.close();
    if (this.pool) await this.pool.end();
    this.sessionStore = null;
    this.pool = null;
  }
}

module.exports = Database;
