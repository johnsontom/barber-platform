"use strict";

const nodemailer = require("nodemailer");
const {
  asDate,
  addMinutes,
  bookingReference
} = require("../bookings/appointment-service");
/** Mail Service. Dependencies and shared workflow state belong to this instance. */
class MailService {
  /** Store dependencies and initialise this service instance. */
  constructor({
    env = process.env,
    transport
  } = {}) {
    this.transport = transport;
    this.env = env;
    this.sendBarberAppointment = this.sendBarberAppointment.bind(this);
    this.sendBookingNotice = this.sendBookingNotice.bind(this);
    this.verifyConnection = this.verifyConnection.bind(this);
    this.sendEmailVerification = this.sendEmailVerification.bind(this);
    this.sendPasswordReset = this.sendPasswordReset.bind(this);
    this.production = this.env.NODE_ENV === "production";
    this.port = Number(this.env.SMTP_PORT || 587);
    this.base = undefined;
    try {
      this.base = new URL(this.env.APP_BASE_URL || (this.production ? "" : `http://localhost:${this.env.PORT || 3000}`));
      if (!["http:", "https:"].includes(this.base.protocol) || this.production && this.base.protocol !== "https:" || this.base.username || this.base.password || this.base.search || this.base.hash || this.base.pathname !== "/") throw new Error();
    } catch {
      Object.assign(this, {
        available: false
      });
      return;
    }
    if (!this.env.MAIL_FROM || /[\r\n]/.test(this.env.MAIL_FROM) || !this.env.SMTP_HOST || !Number.isInteger(this.port) || this.port < 1 || this.port > 65535 || Boolean(this.env.SMTP_USER) !== Boolean(this.env.SMTP_PASSWORD)) {
      Object.assign(this, {
        available: false
      });
      return;
    }
    this.gmail = this.env.SMTP_HOST.toLowerCase() === "smtp.gmail.com";
    if (this.gmail && (!this.env.SMTP_USER || !this.env.SMTP_PASSWORD)) {
      Object.assign(this, {
        available: false
      });
      return;
    }
    this.secure = this.env.SMTP_SECURE === "true" || this.port === 465;
    this.mailTransport = this.transport || nodemailer.createTransport({
      host: this.env.SMTP_HOST,
      port: this.port,
      secure: this.secure,
      requireTLS: this.production || this.gmail || this.env.SMTP_REQUIRE_TLS === "true",
      auth: this.env.SMTP_USER ? {
        user: this.env.SMTP_USER,
        pass: this.env.SMTP_PASSWORD
      } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      disableFileAccess: true,
      disableUrlAccess: true
    });
    Object.assign(this, {
      available: true
    });
  }
  async sendBarberAppointment({
    email,
    appointment: a
  }) {
    const home = a.booking_type === "home";
    const duration = Number(a.saved_duration_minutes ?? a.duration_minutes);
    const date = value => asDate(value).toLocaleString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
    const money = value => `£${Number(value || 0).toFixed(2)}`;
    const end = a.estimated_completion_at || addMinutes(asDate(a.appointment_at), duration);
    const lines = [`Hello ${a.barber_name},`, "", "Your salon manager has confirmed this appointment:", "", `Reference: ${bookingReference(a.id)}`, `Salon: ${a.salon_name}`, `${a.staff_singular || "Barber"}: ${a.barber_name}`, `Service: ${a.service_name}`, `Visit: ${home ? "Home visit" : "At the salon"}`, `${home ? "Arrival at customer's home" : "Appointment time"}: ${date(a.appointment_at)}`, `Treatment duration: ${duration} minutes`, `Treatment finishes: ${date(end)}`, `Customer: ${a.customer_name}`, `Customer email: ${a.customer_email}`, `Location: ${home ? a.service_address : `${a.salon_address}, ${a.salon_city}`}`, `Service price: ${money(a.saved_service_price ?? a.service_price)}`];
    if (home) {
      lines.push(`Travel fee: ${money(a.travel_fee)}`, `Service and travel total: ${money(a.quoted_total)}`, `Depart salon: ${date(a.estimated_departure_at)}`, `Treatment starts: ${date(addMinutes(asDate(end), -duration))}`, `Estimated return to salon: ${date(a.estimated_return_at)}`);
    }
    if (a.notes) lines.push("", `Customer notes: ${a.notes}`);
    lines.push("", "Contact your salon manager about any changes to this appointment.");
    await this.mailTransport.sendMail({
      from: this.env.MAIL_FROM,
      to: {
        address: email
      },
      subject: `Confirmed appointment ${bookingReference(a.id)} - Barber Finder`,
      text: lines.join("\n")
    });
  }
  async sendBookingNotice({
    email,
    appointmentId,
    body,
    noticeKey
  }) {
    const link = new URL(`/appointments/${appointmentId}/confirmation`, this.base);
    await this.mailTransport.sendMail({
      from: this.env.MAIL_FROM,
      to: email,
      messageId: `<${noticeKey}@barber-finder.local>`,
      subject: "Your Barber Finder booking fee",
      text: `${body}\n\nView your appointment and payment status:\n${link.href}`
    });
  }
  async verifyConnection() {
    return this.mailTransport.verify();
  }
  async sendEmailVerification({
    email,
    token
  }) {
    const link = new URL("/verify-email", this.base);
    link.searchParams.set("token", token);
    await this.mailTransport.sendMail({
      from: this.env.MAIL_FROM,
      to: email,
      subject: "Verify your Barber Finder email",
      text: `Welcome to Barber Finder. Verify your email before accessing your customer or salon dashboard.\n\nOpen this link and select Verify email:\n${link.href}\n\nThis link expires in 24 hours and can be used once. Salon managers also require administrator approval to manage a salon.\n\nIf you did not create this account, you can ignore this email.`
    });
  }
  async sendPasswordReset({
    email,
    token
  }) {
    const link = new URL("/reset-password", this.base);
    link.searchParams.set("token", token);
    await this.mailTransport.sendMail({
      from: this.env.MAIL_FROM,
      to: email,
      subject: "Reset your Barber Finder password",
      text: `You requested a password reset for your Barber Finder account.\n\nReset your password:\n${link.href}\n\nThis link expires in 30 minutes and can be used once.\n\nIf you did not request this, you can ignore this email. Your password will stay the same.`
    });
  }
}


/** Compatibility factory; new code may construct MailService directly. */
function createResetMailer(...args) {
  return new MailService(...args);
}

module.exports = {
  createResetMailer,
  MailService
};
