"use strict";

const Entity = require("../entity");
/** The relation assigning a treatment to a salon staff member. Database table: salon_barber_services. */
class BarberService extends Entity {
  static table = "salon_barber_services";
  static primaryKey = Object.freeze(["barber_id", "service_id"]);
  static columns = Object.freeze(["salon_id", "barber_id", "service_id"]);
  links(barberId, serviceId) {
    return Number(this.barber_id) === Number(barberId) && Number(this.service_id) === Number(serviceId);
  }
}

module.exports = BarberService;
