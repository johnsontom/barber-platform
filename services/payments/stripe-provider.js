"use strict";

const Stripe = require("stripe");
/** Stripe Provider. Dependencies and shared workflow state belong to this instance. */
class StripeProvider {
  /** Store dependencies and initialise this service instance. */
  constructor(env = process.env, {
    client
  } = {}) {
    this.env = env;
    this.client = client;
    this.verifyWebhook = this.verifyWebhook.bind(this);
    this.createCheckout = this.createCheckout.bind(this);
    this.checkout = this.checkout.bind(this);
    this.refund = this.refund.bind(this);
    this.retrieveRefund = this.retrieveRefund.bind(this);
    this.ensure = this.ensure.bind(this);
    this.key = this.env.STRIPE_SECRET_KEY || "";
    this.mode = this.env.STRIPE_MODE || "test";
    this.allowed = this.mode === "test" ? this.key.startsWith("sk_test_") : this.mode === "live" && this.env.STRIPE_LIVE_COLLECTION_ENABLED === "true" && this.key.startsWith("sk_live_");
    this.ready = this.allowed && Boolean(this.env.STRIPE_WEBHOOK_SECRET);
    this.stripe = this.allowed ? this.client || new Stripe(this.key, {
      maxNetworkRetries: 2,
      timeout: 15000
    }) : null;
  }
  verifyWebhook(rawBody, signature) {
    this.ensure();
    const event = this.stripe.webhooks.constructEvent(rawBody, signature, this.env.STRIPE_WEBHOOK_SECRET);
    if (Boolean(event.livemode) !== (this.mode === "live")) throw new Error("Webhook mode mismatch");
    return event;
  }
  async createCheckout(payment, baseUrl) {
    this.ensure();
    return this.stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      client_reference_id: String(payment.appointment_id),
      metadata: {
        payment_id: String(payment.id),
        appointment_id: String(payment.appointment_id),
        customer_id: String(payment.customer_id)
      },
      payment_intent_data: {
        metadata: {
          payment_id: String(payment.id)
        }
      },
      line_items: [{
        price_data: {
          currency: "gbp",
          unit_amount: Number(payment.fee_pence),
          product_data: {
            name: "Barber Finder platform booking fee"
          }
        },
        quantity: 1
      }],
      expires_at: Math.floor(new Date(payment.hold_expires_at).getTime() / 1000),
      success_url: `${baseUrl}/appointments/${payment.appointment_id}/payment?returned=1`,
      cancel_url: `${baseUrl}/appointments/${payment.appointment_id}/payment?abandoned=1`
    }, {
      idempotencyKey: `barber-finder-checkout-${payment.id}`
    });
  }
  async checkout(id) {
    this.ensure();
    return this.stripe.checkout.sessions.retrieve(id, {
      expand: ["payment_intent"]
    });
  }
  async refund(payment, refund) {
    this.ensure();
    // A stable key survives crashes and retries; Stripe also prevents refunding
    // more than this fee-only charge. Service/travel payments never enter here.
    return this.stripe.refunds.create({
      payment_intent: payment.payment_intent_id,
      amount: Number(refund.refund_pence),
      metadata: {
        booking_refund_id: String(refund.id),
        attempt_number: String(refund.attempt_number)
      }
    }, {
      idempotencyKey: `barber-finder-refund-${refund.id}-${refund.attempt_number}`
    });
  }
  async retrieveRefund(id) {
    this.ensure();
    return this.stripe.refunds.retrieve(id);
  }


  /** Require an enabled, configured payment provider before a Stripe operation. */
  ensure() {
    if (!this.ready) throw Object.assign(new Error("Stripe test checkout needs configuration."), {
      code: "PAYMENTS_UNCONFIGURED"
    });
  }
}


/** Compatibility factory; new code may construct StripeProvider directly. */
function createStripeProvider(...args) {
  return new StripeProvider(...args);
}

module.exports = {
  createStripeProvider,
  StripeProvider
};
