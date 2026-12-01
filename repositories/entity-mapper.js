"use strict";

const {
  entityTypes
} = require("../models");

/** Convert MySQL rows into entities using original table metadata, not SQL guessing. */
class EntityMapper {
  constructor(types = entityTypes) {
    this.types = types;
  }
  hydrate(rows, fields = []) {
    // INSERT/UPDATE packets and aggregate-only results remain ordinary results.
    if (!Array.isArray(rows) || !Array.isArray(fields)) return rows;
    const firstColumn = fields.find(field => field.orgTable && this.types[field.orgTable]);
    const Model = firstColumn && this.types[firstColumn.orgTable];
    return Model ? rows.map(row => Model.fromRow(row)) : rows;
  }
}

module.exports = EntityMapper;
