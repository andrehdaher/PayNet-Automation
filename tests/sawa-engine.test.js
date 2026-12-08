import { test } from "node:test";
import assert from "node:assert/strict";
import { createPaymentEngine } from "../src/services/paymentEngine.js";
import { sawaProvider } from "../src/providers/sawa/index.js";

// All HTTP and storage operations are local mocks.
// A verified identity is simulated ONLY in tests to exercise the guarded path.
const PHONE = "4730893";
const SUBSCRIBER_ID = `13${PHONE}`;
const AMOUNT = 20000;
const config = Object.freeze({
  id: "sawa", adapter: "sawa", mode: "http",
  url: "http://sp.sawaisp.sy", allowInsecureHttp: true,
});
const searchData = { full_name: "Mock subscriber", balance: 0, pkg_price: 20000 };
const chargePath = "/charge_balance_to_customer";
const chargeHTML = `
<form id="from_charge_balance_to_customer" method="post" action="${chargePath}">
  <input name="_token" value="mock-token">
  <input name="phone_number">
  <select name="city_code"><option value="13">13</option></select>
  <input name="amount"><input name="amount_raw">
  <input name="amount_confirmation"><input name="amount_confirmation_raw">
</form><input name="note">`;

function setup({ verifiedIdentity = false, disconnect = false } = {}) {
  const records = new Map();
  const calls = { login: 0, search: 0, prepare: 0, post: 0, close: 0 };
  const unresolved = ["processing", "confirming", "verification_required"];
  const store = {
    async getPayment(orderId) { return records.get(orderId) ?? null; },
    async getUnresolvedPayment(provider, subscriberId) {
      return [...records.values()].find(r => r.provider === provider &&
        r.subscriber_id === subscriberId && unresolved.includes(r.status)) ?? null;
    },
    async reservePreparation({ orderId, provider, subscriberId, amount, phone }) {
      if (records.has(orderId) || await this.getUnresolvedPayment(provider, subscriberId)) {
        return { allowed: false, reason: "PAYMENT_RESERVATION_CONFLICT" };
      }
      const claimId = `claim-${orderId}`;
      records.set(orderId, { order_id: orderId, provider, subscriber_id: subscriberId,
        amount, phone, claim_id: claimId, status: "processing", stage: "preparation_reserved" });
      return { allowed: true, claimId };
    },
    async reserveConfirmation({ orderId, claimId, provider, subscriberId, amount, receiptNumber, transactionId }) {
      const r = records.get(orderId);
      assert.equal(r.status, "processing");
      assert.equal(r.claim_id, claimId);
      assert.equal(r.provider, provider);
      assert.equal(r.subscriber_id, subscriberId);
      assert.equal(r.amount, amount);
      assert.equal(receiptNumber, `SAWA-${orderId}`);
      assert.equal(transactionId, receiptNumber);
      Object.assign(r, { status: "confirming", stage: "confirmation", receipt_number: receiptNumber,
        transaction_id: transactionId, reference_type: "internal" });
      return { allowed: true };
    },
    async markProviderAccepted({ orderId, claimId, provider, subscriberId, amount, receiptNumber, transactionId }) {
      const r = records.get(orderId);
      assert.equal(r.status, "confirming");
      assert.equal(r.claim_id, claimId);
      assert.equal(r.provider, provider);
      assert.equal(r.subscriber_id, subscriberId);
      assert.equal(r.amount, amount);
      assert.equal(r.receipt_number, receiptNumber);
      assert.equal(r.transaction_id, transactionId);
      Object.assign(r, { status: "verification_required", stage: "provider_accepted",
        reason: "PROVIDER_ACCEPTED_PENDING", verification_method: "provider_response" });
    },
    async markVerificationRequired(orderId, reason, claimId) {
      const r = records.get(orderId);
      assert.equal(r.claim_id, claimId);
      if (r.status === "verification_required") return r;
      assert.ok(["processing", "confirming"].includes(r.status));
      Object.assign(r, { status: "verification_required", reason });
      return r;
    },
    async markCompleted() { assert.fail("SAWA must never be marked completed by acceptance alone"); },
  };

  const client = {
    async get(path) {
      if (path.startsWith(`/adslclients/getAdslMemberInfoAjax/${SUBSCRIBER_ID}?_=`)) {
        calls.search++;
        return { status: () => 200, json: async () => ({ ...searchData }) };
      }
      assert.equal(path, chargePath);
      calls.prepare++;
      return { status: () => 200, text: async () => chargeHTML };
    },
    async post(path, options) {
      calls.post++;
      assert.equal(path, chargePath);
      assert.equal(options.maxRedirects, 0);
      assert.equal(options.maxRetries, 0);
      assert.equal(options.form.phone_number, PHONE);
      assert.equal(options.form.city_code, "13");
      assert.equal(options.form._token, "mock-token");
      for (const key of ["amount", "amount_raw", "amount_confirmation", "amount_confirmation_raw"]) {
        assert.equal(options.form[key], String(AMOUNT));
      }
      assert.ok([...records.values()].some(r => r.status === "confirming" && r.subscriber_id === SUBSCRIBER_ID));
      if (disconnect) throw new Error("Mock connection lost after send attempt");
      return { status: () => 200, text: async () => '<div class="alert-success">تم تسجيل طلبك بنجاح</div>' };
    },
  };

  const adapter = { http: {
    ...sawaProvider.http,
    async login(session) {
      calls.login++;
      session.authenticated = true;
      return { success: true, provider: "sawa", authenticated: true };
    },
    ...(verifiedIdentity ? {
      async search(session, phone, providerConfig) {
        // Test fixture only: reuse the real search parser, then simulate verified identity.
        const result = await sawaProvider.search(session, phone, providerConfig);
        assert.equal(result.status, "subscriber_found");
        assert.equal(result.subscriber.identityVerified, false);
        return { ...result, status: "ready_for_payment", identityVerified: true,
          subscriber: { ...result.subscriber, identityVerified: true } };
      },
    } : {}),
  } };

  const engine = createPaymentEngine({
    store,
    getProvider(id) { assert.equal(id, "sawa"); return { config, adapter }; },
    async getHttpSession(key, url, options) {
      assert.equal(key, "sawa");
      assert.equal(url, config.url);
      assert.equal(options.allowInsecureHttp, true);
      return { provider: key, url, client, authenticated: false };
    },
    async removeHttpSession(key) { assert.equal(key, "sawa"); calls.close++; },
    async enqueuePayment(provider, task) { assert.equal(provider, "sawa"); return task(); },
  });
  const pay = (orderId) => engine.executePayment({ orderId, provider: "sawa", phone: `013-${PHONE}`, amount: AMOUNT });
  return { engine, pay, records, calls };
}

test("SAWA: unverified identity blocks payment before preparation", async () => {
  const h = setup();
  const r = await h.pay("TEST-BLOCKED");
  assert.equal(r.success, false);
  assert.equal(r.status, "manual_required");
  assert.ok(["SUBSCRIBER_SEARCH_FAILED", "SUBSCRIBER_IDENTITY_NOT_VERIFIED", "SUBSCRIBER_NOT_VERIFIED"].includes(r.reason));
  assert.equal(h.calls.login, 1);
  assert.equal(h.calls.search, 1);
  assert.equal(h.calls.prepare, 0);
  assert.equal(h.calls.post, 0);
  assert.equal(h.records.size, 0);
  assert.equal(h.calls.close, 1);
});

test("SAWA: accepted request is saved as verification_required, not completed", async () => {
  const h = setup({ verifiedIdentity: true });
  const r = await h.pay("TEST-ACCEPTED");
  assert.equal(r.success, false);
  assert.equal(r.status, "verification_required");
  assert.equal(r.reason, "PROVIDER_ACCEPTED_PENDING");
  assert.equal(r.providerAccepted, true);
  assert.equal(r.receiptNumber, "SAWA-TEST-ACCEPTED");
  assert.equal(h.calls.prepare, 1);
  assert.equal(h.calls.post, 1);
  const saved = await h.engine.getPaymentStatus("TEST-ACCEPTED");
  assert.equal(saved.status, "verification_required");
  assert.equal(saved.stage, "provider_accepted");
  assert.equal(saved.reason, "PROVIDER_ACCEPTED_PENDING");
  assert.equal(saved.referenceType, "internal");
  assert.equal(saved.verificationMethod, "provider_response");
});

test("SAWA: same order cannot be sent twice", async () => {
  const h = setup({ verifiedIdentity: true });
  assert.equal((await h.pay("TEST-DUPLICATE")).providerAccepted, true);
  const r = await h.pay("TEST-DUPLICATE");
  assert.equal(r.status, "verification_required");
  assert.equal(r.reason, "ORDER_ALREADY_EXISTS");
  assert.equal(h.calls.post, 1);
});

test("SAWA: unresolved subscriber blocks a different order", async () => {
  const h = setup({ verifiedIdentity: true });
  assert.equal((await h.pay("TEST-FIRST")).providerAccepted, true);
  const r = await h.pay("TEST-SECOND");
  assert.equal(r.status, "verification_required");
  assert.equal(r.reason, "SUBSCRIBER_HAS_UNRESOLVED_PAYMENT");
  assert.equal(h.calls.post, 1);
  assert.equal(h.records.size, 1);
});

test("SAWA: connection loss requires verification without resend", async () => {
  const h = setup({ verifiedIdentity: true, disconnect: true });
  const r = await h.pay("TEST-DISCONNECT");
  assert.equal(r.success, false);
  assert.equal(r.status, "verification_required");
  assert.equal(r.reason, "SEND_AND_VERIFY_FAILED");
  assert.equal(h.calls.post, 1);
  assert.equal((await h.engine.getPaymentStatus("TEST-DISCONNECT")).status, "verification_required");
  assert.equal((await h.pay("TEST-DISCONNECT")).reason, "ORDER_ALREADY_EXISTS");
  assert.equal(h.calls.post, 1);
});
