import { createMongoPaymentStore } from "./mongoPaymentStore.js";

import {
  getHttpSession,
  removeHttpSession,
} from "./sessionManager.js";

import { getProvider } from "./providerManager.js";

import { enqueuePayment } from "./paymentQueue.js";

import { normalizePhone } from "../utils/phoneUtils.js";

const store = createMongoPaymentStore();

export const executePayment = async ({
  orderId,
  provider,
  phone,
  amount,
}) => {

  // Validate payment data
  if (
    !orderId ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  ) {
    throw new Error("Invalid payment data");
  }

  const paymentLabel = `[Payment ${JSON.stringify(orderId)}]`;

  const logPayment = (step) =>
    console.log(`${paymentLabel} ${step}`);

  const result = await enqueuePayment(provider, async () => {

    logPayment("started");

    let session;
    let existing;
    let stage = "initialization";

    try {

      // =====================================
      // 1. Check existing order
      // =====================================

      existing = await store.getPayment(orderId);

      if (existing) {

        if (
          existing.provider !== provider ||
          existing.amount !== amount
        ) {
          return {
            success: false,
            orderId,
            status: "verification_required",
            reason: "ORDER_ID_CONFLICT",
          };
        }

        if (existing.status !== "completed") {
          return {
            success: false,
            orderId,
            status: "verification_required",
            reason: "ORDER_ALREADY_EXISTS",
          };
        }
      }

      // =====================================
      // 2. Validate and normalize phone
      // =====================================

      stage = "phone_validation";

      let normalizedPhone;

      try {
        normalizedPhone = normalizePhone(phone);

      } catch (error) {

        if (error.code === "INVALID_PHONE_FORMAT") {

          logPayment("invalid phone format");

          return {
            success: false,
            orderId,
            status: existing
              ? "verification_required"
              : "manual_required",
            reason: "INVALID_PHONE_FORMAT",
          };
        }

        throw error;
      }

      logPayment("phone validated");

      // =====================================
      // 3. Select provider
      // =====================================

      stage = "provider_selection";

      const { config, adapter } = getProvider(provider);

      if (config.mode !== "http") {
        throw new Error("Unsupported provider mode");
      }

      session = await getHttpSession(
        provider,
        config.url
      );

      // =====================================
      // 4. Login
      // =====================================

      stage = "login";

      if (!session.authenticated) {
        await adapter.http.login(session, config);
      }

      logPayment("session ready");

      // =====================================
      // 5. Search subscriber
      // =====================================

      stage = "search";

      const searchResult = await adapter.http.search(
        session,
        phone
      );

      if (
        !searchResult?.success ||
        searchResult.status !== "ready_for_payment"
      ) {
        return {
          success: false,
          orderId,
          status: existing
            ? "verification_required"
            : "manual_required",
          reason: "SUBSCRIBER_SEARCH_FAILED",
        };
      }

      const subscriber = searchResult.subscriber;

      if (
        !subscriber?.subscriberId ||
        normalizePhone(subscriber.phone) !== normalizedPhone
      ) {
        return {
          success: false,
          orderId,
          status: existing
            ? "verification_required"
            : "manual_required",
          reason: "PHONE_MISMATCH",
        };
      }

      logPayment("subscriber verified");

      // =====================================
      // 6. Return existing completed payment
      // =====================================

      if (existing) {

        if (
          existing.subscriber_id !==
          subscriber.subscriberId
        ) {
          return {
            success: false,
            orderId,
            status: "verification_required",
            reason: "ORDER_ID_CONFLICT",
          };
        }

        return {
          success: true,
          orderId,
          status: "completed",
          amount: existing.amount,
          receiptNumber: existing.receipt_number,
          recordNumber: existing.record_number,
        };
      }

      // =====================================
      // 7. Check unresolved subscriber payments
      // =====================================

      stage = "subscriber_guard";

      const unresolved = await store.getUnresolvedPayment(
        provider,
        subscriber.subscriberId
      );

      if (unresolved) {
        return {
          success: false,
          orderId,
          status: "verification_required",
          reason: "SUBSCRIBER_HAS_UNRESOLVED_PAYMENT",
        };
      }

      // =====================================
      // 8. Prepare payment
      // =====================================

      stage = "preparation";

      const prepared = await adapter.http.prepare(
        session,
        subscriber,
        amount
      );

      // =====================================
      // 9. Submit preparation
      // =====================================

      stage = "submit_preparation";

      const confirmation = await adapter.http.submit(
        session,
        prepared
      );

      if (
        !confirmation?.success ||
        confirmation.status !== "awaiting_confirmation"
      ) {
        return {
          success: false,
          orderId,
          status: "manual_required",
          reason: "PREPARATION_NOT_VERIFIED",
        };
      }

      // Validate confirmation data

      if (
        confirmation.amount !== amount ||
        confirmation.fee !== 0 ||
        confirmation.total !== amount ||
        confirmation.subscriberId !== subscriber.subscriberId
      ) {
        return {
          success: false,
          orderId,
          status: "manual_required",
          reason: "CONFIRMATION_MISMATCH",
        };
      }

      logPayment("preparation verified");

      // =====================================
      // 10. Confirm financial payment
      // =====================================

      stage = "confirmation";

      logPayment("final confirmation started");

      const result = await adapter.http.confirm({
        session,
        store,
        orderId,
        subscriber,
        confirmation,
      });

      // =====================================
      // 11. Successful payment
      // =====================================

      if (
        result?.success === true &&
        result.status === "completed"
      ) {
        return {
          success: true,
          orderId,
          status: "completed",
          amount: result.amount,
          receiptNumber: result.receiptNumber ?? null,
          recordNumber: result.recordNumber ?? null,
        };
      }

      // =====================================
      // 12. Unknown payment result
      // =====================================

      return {
        success: false,
        orderId,
        status: "verification_required",
        reason:
          /^[A-Z0-9_]{1,80}$/.test(result?.reason || "")
            ? result.reason
            : "CONFIRMATION_NOT_VERIFIED",
      };

    } catch (error) {

      console.error("[Payment Engine] Failed:", {
        orderId,
        provider,
        stage,
        errorName: error.name,
        errorCode: error.code,
      });

      const uncertain =
        Boolean(existing) ||
        [
          "initialization",
          "subscriber_guard",
          "submit_preparation",
          "confirmation",
        ].includes(stage);

      return {
        success: false,
        orderId,
        status: uncertain
          ? "verification_required"
          : "manual_required",
        reason: `FAILED_AT_${stage.toUpperCase()}`,
      };

    } finally {

      if (session) {
        await removeHttpSession(provider)
          .catch(() => {});
      }

    }
  });

  logPayment(
    `finished: ${result.status}${
      result.reason ? ` (${result.reason})` : ""
    }`
  );

  return result;
};

// =============================================
// Read payment status
// =============================================

export const getPaymentStatus = async (orderId) => {

  const payment = await store.getPayment(orderId);

  if (!payment) {
    return {
      orderId,
      status: "unknown",
    };
  }

  return {
    orderId,
    provider: payment.provider,
    status: payment.status,
    amount: payment.amount,
    receiptNumber: payment.receipt_number,
    recordNumber: payment.record_number,
  };
};