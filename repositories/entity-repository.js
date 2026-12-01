"use strict";

const {
  entityTypes
} = require("../models");

/** Read repository shared by the registered entities, including composite keys. */
class EntityRepository {
  constructor({
    getPool,
    Model
  }) {
    if (entityTypes[Model?.table] !== Model) throw new TypeError("Choose a registered entity model.");
    this.getPool = getPool;
    this.Model = Model;
  }


  /** Only model-declared columns can become SQL identifiers; values stay bound. */
  column(name) {
    if (!this.Model.columns.includes(name)) throw new TypeError("Unknown entity column.");
    return "`" + name + "`";
  }
  async select(sql, values = []) {
    const [rows] = await this.getPool().execute(sql, values);
    return rows.map(row => this.Model.fromRow(row));
  }
  async findById(identity) {
    const keys = this.Model.primaryKey;
    const record = typeof identity === "object" && identity !== null ? identity : {
      [keys[0]]: identity
    };
    if (keys.some(key => record[key] === undefined || record[key] === null)) return null;
    const where = keys.map(key => this.column(key) + " = ?").join(" AND ");
    const rows = await this.select("SELECT * FROM `" + this.Model.table + "` WHERE " + where + " LIMIT 1", keys.map(key => record[key]));
    return rows[0] || null;
  }
}

module.exports = EntityRepository;
