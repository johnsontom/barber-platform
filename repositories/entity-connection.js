"use strict";

const EntityMapper = require("./entity-mapper");

/** A MySQL pool or transaction connection that returns entity instances. */
class EntityConnection {
  constructor(client, mapper = new EntityMapper()) {
    this.client = client;
    this.mapper = mapper;
  }
  async execute(sql, values = []) {
    const [rows, fields] = await this.client.execute(sql, values);
    return [this.mapper.hydrate(rows, fields), fields];
  }
  async query(sql, values = []) {
    const [rows, fields] = await this.client.query(sql, values);
    return [this.mapper.hydrate(rows, fields), fields];
  }


  /** Keep the same physical connection throughout an appointment transaction. */
  async getConnection() {
    return new EntityConnection(await this.client.getConnection(), this.mapper);
  }
  beginTransaction() {
    return this.client.beginTransaction();
  }
  commit() {
    return this.client.commit();
  }
  rollback() {
    return this.client.rollback();
  }
  release() {
    return this.client.release();
  }
  end() {
    return this.client.end();
  }
}

module.exports = EntityConnection;
