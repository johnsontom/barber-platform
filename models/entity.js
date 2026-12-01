"use strict";

/** Base for database records. Column names remain compatible with SQL and Pug. */
class Entity {
  constructor(record = {}) {
    for (const [key, value] of Object.entries(record)) {
      if (!["__proto__", "constructor", "prototype"].includes(key)) this[key] = value;
    }
  }


  /** Accept both existing entities and ordinary rows from test or database clients. */
  static fromRow(record) {
    return record instanceof this ? record : new this(record);
  }


  /** Return the identity, including composite keys used by relation tables. */
  identity() {
    return Object.fromEntries(this.constructor.primaryKey.map(column => [column, this[column]]));
  }


  /** Test whether every part of the database identity is present. */
  isPersisted() {
    return Object.values(this.identity()).every(value => value !== null && value !== undefined);
  }


  /** Convert to a plain record for view models, snapshots, or SQL write values. */
  toRecord() {
    return {
      ...this
    };
  }


  /** Preserve existing JSON response shapes; subclasses can hide private fields. */
  toJSON() {
    return this.toRecord();
  }
}

module.exports = Entity;
