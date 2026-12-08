import { createMongoPaymentStore } from "./mongoPaymentStore.js";

import { getHttpSession, removeHttpSession } from "./sessionManager.js";

import { getProvider } from "./providerManager.js";

import { enqueuePayment } from "./paymentQueue.js";

import { normalizePhone } from "../utils/phoneUtils.js";

const defaultDependencies = Object.freeze({
  getHttpSession,
  removeHttpSession,
  getProvider,
  enqueuePayment,
});

// Dependency injection for isolated integration tests.
// Production exports below continue to use the real services.
export function createPaymentEngine(overrides = {}) {
  const {
    store = createMongoPaymentStore(),
    getHttpSession,
    removeHttpSession,
    getProvider,
    enqueuePayment,
  } = { ...defaultDependencies, ...overrides };

// =============================================
// Execute payment
// =============================================

const executePayment = async ({
  orderId,
  provider,
  phone,
  amount,
}) => {

  // Validate payment data

  if (
    typeof orderId !== "string" ||
    !orderId.trim() ||
    orderId !== orderId.trim() ||
    orderId.length > 128 ||
    typeof provider !== "string" ||
    !provider.trim() ||
    provider !== provider.trim() ||
    !Number.isSafeInteger(amount) ||
    amount <= 0
  ) {
    throw new Error("Invalid payment data");
  }

  const paymentLabel =
    `[Payment ${JSON.stringify(orderId)}] [${provider}]`;

  const logPayment = (step) =>
    console.log(`${paymentLabel} ${step}`);

  const failure = (status, reason) => ({
    success: false,
    orderId,
    provider,
    status,
    reason,
  });

  const result = await enqueuePayment(provider, async () => {
    logPayment("started");

    let session;
    let existing;
    let claimId = null;

    let stage = "initialization";

    // =====================================
    // Handle uncertain payment
    // =====================================

    const requireVerification = async (reason) => {

      if (claimId) {

        try {

          await store.markVerificationRequired(
            orderId,
            reason,
            claimId
          );

        } catch (error) {

          console.error(
            "[Payment Engine] Cannot save verification status:",
            {
              orderId,
              provider,
              errorName: error.name,
            }
          );
        }
      }

      return failure(
        "verification_required",
        reason
      );
    };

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
          return failure(
            "verification_required",
            "ORDER_ID_CONFLICT"
          );
        }

        if (existing.status !== "completed") {
          return failure(
            "verification_required",
            "ORDER_ALREADY_EXISTS"
          );
        }
      }

      // =====================================
      // 2. Normalize phone
      // =====================================

      stage = "phone_validation";

      let normalizedPhone;

      try {

        normalizedPhone = normalizePhone(phone);
      } catch (error) {
        if (error.code === "INVALID_PHONE_FORMAT") {

          return failure(
            existing
              ? "verification_required"
              : "manual_required",
            "INVALID_PHONE_FORMAT"
          );
        }

        throw error;
      }

      logPayment("phone validated");

      // =====================================
      // 3. Select provider
      // =====================================

      stage = "provider_selection";

      const { config, adapter } = getProvider(provider);
const isView = config.adapter === "view";

const isSawa = config.adapter === "sawa";

const isDirectPayment = isView || isSawa;
      if (
        config.id !== provider ||
        config.mode !== "http"
      ) {
        throw new Error("Invalid provider configuration");
      }

session = await getHttpSession(
  config.id,
  config.url,
  {
    allowInsecureHttp:
      config.allowInsecureHttp === true,
  }
);
      if (
        session.provider !== provider ||
        session.url !== config.url
      ) {
        throw new Error("Provider session mismatch");
      }

      // =====================================
      // 4. Login
      // =====================================

      stage = "login";

      if (!session.authenticated) {

        const loginResult = await adapter.http.login(
          session,
          config
        );

        if (
          loginResult?.success !== true ||
          loginResult.provider !== provider ||
          loginResult.authenticated !== true ||
          session.authenticated !== true
        ) {
          throw new Error("Provider login not verified");
        }
      }

      logPayment("session ready");

      // =====================================
      // 5. Search subscriber
      // =====================================

      stage = "search";
const searchResult = await adapter.http.search(
    session,
    normalizedPhone,
    config
);

      if (searchResult?.provider !== provider) {
        return failure(
          "verification_required",
          "SEARCH_PROVIDER_MISMATCH"
        );
      }

      if (
        searchResult.success !== true ||
        searchResult.status !== "ready_for_payment"
      ) {
        return failure(
          existing ||
          searchResult.status !== "manual_required"
            ? "verification_required"
            : "manual_required",

          "SUBSCRIBER_SEARCH_FAILED"
        );
      }

      const subscriber = searchResult.subscriber;

      let subscriberPhone;

      try {

        subscriberPhone = normalizePhone(
          subscriber?.phone
        );

      } catch (error) {

        if (error.code !== "INVALID_PHONE_FORMAT") {
          throw error;
        }

        return failure(
          existing
            ? "verification_required"
            : "manual_required",

          "PHONE_MISMATCH"
        );
      }


if (
  typeof subscriber?.subscriberId !== "string" ||

  !/^\d+$/.test(subscriber.subscriberId) ||

  (!isDirectPayment && !subscriber.paymentPath) ||

  (
    isView &&
    (
      typeof subscriber.username !== "string" ||
      !subscriber.username.trim()
    )
  ) ||

(
  isSawa &&
  (
    subscriber.requestedPhone !== subscriber.subscriberId ||

    subscriber.requestedPhone !== `13${normalizedPhone}` ||

    (
      subscriber.identityVerified !== true &&
      !(
        config.allowPhoneLookupPayment === true &&
        subscriber.phoneLookupVerified === true
      )
    )
  )
) ||

  subscriberPhone !== normalizedPhone
) {

  return failure(
    existing
      ? "verification_required"
      : "manual_required",

    "SUBSCRIBER_NOT_VERIFIED"
  );
}

      logPayment("subscriber verified");

      // =====================================
      // 6. Return existing completed payment
      // =====================================

      if (existing) {

        if (
          existing.subscriber_id !== subscriber.subscriberId ||
          (
            existing.phone &&
            normalizePhone(existing.phone) !== normalizedPhone
          )
        ) {
          return failure(
            "verification_required",
            "ORDER_ID_CONFLICT"
          );
        }

        logPayment("returning existing completed payment");

        return {
          success: true,
          orderId,
          provider,
          status: "completed",
          amount: existing.amount,

          receiptNumber:
            existing.receipt_number ?? null,

          recordNumber:
            existing.record_number ?? null,

          referenceType:
            existing.reference_type ?? "provider",

          verificationMethod:
            existing.verification_method ?? null,
        };
      }

      // =====================================
      // 7. Check unresolved subscriber payments
      // =====================================

      stage = "subscriber_guard";

      const unresolved =
        await store.getUnresolvedPayment(
          provider,
          subscriber.subscriberId
        );

      if (unresolved) {
        return failure(
          "verification_required",
          "SUBSCRIBER_HAS_UNRESOLVED_PAYMENT"
        );
      }

      // =====================================
      // 8. Prepare payment form
      // =====================================

      stage = "preparation";

      const prepared = await adapter.http.prepare(
        session,
        subscriber,
        amount,
        config
      );

      if (prepared?.provider !== provider) {
        return failure(
          "verification_required",
          "PREPARATION_PROVIDER_MISMATCH"
        );
      }

      if (
        prepared.success !== true ||
        prepared.status !== "payment_prepared" ||
        prepared.subscriberId !== subscriber.subscriberId ||
        prepared.amount !== amount
      ) {
        return failure(
          "manual_required",
          "PREPARATION_NOT_VERIFIED"
        );
      }

      logPayment("payment prepared");

      // =====================================
      // 9. Reserve payment in MongoDB
      // =====================================

      stage = "preparation_reservation";

      const reservation = await store.reservePreparation({
        orderId,
        provider,
        subscriberId: subscriber.subscriberId,
        amount,
        phone: normalizedPhone,
      });

      if (reservation?.allowed !== true) {

        return failure(
          "verification_required",

          typeof reservation?.reason === "string" &&
          /^[A-Z0-9_]{1,80}$/.test(reservation.reason)
            ? reservation.reason
            : "PREPARATION_RESERVATION_FAILED"
        );
      }

      if (
        typeof reservation.claimId !== "string" ||
        !reservation.claimId.trim()
      ) {
        return failure(
          "verification_required",
          "INVALID_PAYMENT_CLAIM"
        );
      }

      claimId = reservation.claimId;

      logPayment("preparation reserved in MongoDB");

      // =====================================
      // 10. Submit preparation
      // =====================================

      stage = "submit_preparation";

      const confirmation = await adapter.http.submit(
        session,
        prepared,
        orderId,
        config
      );

      if (confirmation?.provider !== provider) {

        return await requireVerification(
          "CONFIRMATION_PROVIDER_MISMATCH"
        );
      }

      if (
        confirmation.success !== true ||
        confirmation.status !== "awaiting_confirmation"
      ) {

        return await requireVerification(
          "PREPARATION_NOT_VERIFIED"
        );
      }

      // Validate confirmation data

      if (
        confirmation.amount !== amount ||
        confirmation.fee !== 0 ||
        confirmation.total !== amount ||
        confirmation.subscriberId !== subscriber.subscriberId ||
        typeof confirmation.receiptNumber !== "string" ||
        !confirmation.receiptNumber.trim() ||
        typeof confirmation.transactionId !== "string" ||
        !confirmation.transactionId.trim() ||
        confirmation.receiptNumber !== confirmation.transactionId||
(
  isDirectPayment &&
  (
    confirmation.referenceType !== "internal" ||

    confirmation.receiptNumber !==
      `${provider.toUpperCase()}-${orderId}`
  )
)
      ) {

        return await requireVerification(
          "CONFIRMATION_MISMATCH"
        );
      }

      logPayment("preparation verified");

      // =====================================
      // 11. Confirm financial payment
      // =====================================

      stage = "confirmation";

      logPayment("final confirmation started");


let paymentRequestSent = false;

// =====================================
// SAWA financial request handler
// =====================================

const sendPayment = async (path, options = {}) => {

  if (
    !isSawa ||
    session.provider !== "sawa" ||
    session.authenticated !== true
  ) {
    throw new Error("Invalid SAWA payment session");
  }

  if (path !== "/charge_balance_to_customer") {
    throw new Error("Invalid SAWA payment destination");
  }

  if (paymentRequestSent) {
    throw new Error("Duplicate SAWA payment request");
  }

  const form = options.form;

  if (
    !form ||
    form.phone_number !== normalizedPhone ||
    form.city_code !== "13" ||
    form.amount !== String(amount) ||
    form.amount_raw !== String(amount) ||
    form.amount_confirmation !== String(amount) ||
    form.amount_confirmation_raw !== String(amount) ||
    typeof form._token !== "string" ||
    !form._token.trim()
  ) {
    throw new Error("SAWA payment payload mismatch");
  }

  paymentRequestSent = true;

  return session.client.post(path, {
    form,
    maxRedirects: 0,
    maxRetries: 0,
  });
};

// =====================================
// Confirm financial payment
// =====================================

const result = await adapter.http.confirm({

  session,

  config,

  store,

  orderId,

  claimId,

  subscriber,

  confirmation,

  ...(isSawa ? { sendPayment } : {}),
});



// =====================================
// Handle SAWA provider acceptance
// =====================================

if (
  isSawa &&
  result?.success === true &&
  result.status === "payment_accepted"
) {

  if (
    result.provider !== provider ||
    result.orderId !== orderId ||
    result.amount !== amount ||
    result.subscriberId !== subscriber.subscriberId ||
    result.receiptNumber !== confirmation.receiptNumber ||
    result.transactionId !== confirmation.transactionId ||
    result.referenceType !== "internal" ||
    result.verificationMethod !== "provider_response" ||
    result.providerAcceptanceOnly !== true
  ) {

    return await requireVerification(
      "SAWA_ACCEPTANCE_MISMATCH"
    );
  }

  logPayment("SAWA payment accepted by provider");

  return {

    success: false,

    orderId,

    provider,

    status: "verification_required",

    reason: "PROVIDER_ACCEPTED_PENDING",

    amount,

    subscriberId: subscriber.subscriberId,

    receiptNumber: result.receiptNumber,

    referenceType: "internal",

    verificationMethod: "provider_response",

    providerAccepted: true,

    providerAcceptanceOnly: true,
  };

}


// ==========================================
// Handle SAWA restricted payment
// ==========================================

if (
    isSawa &&
    result?.success === false &&
    result.provider === provider &&
    result.orderId === orderId &&
    result.status === "manual_required" &&
    result.reason === "PROVIDER_RETRY_RESTRICTED" &&
    result.providerRejected === true
) {

    logPayment(
        "SAWA rejected payment - manual payment required"
    );

    return {
        ...failure(
            "manual_required",
            result.reason
        ),

        providerRejected: true,
    };
}




      // Handle confirmed insufficient balance

if (
    provider === "view" &&
    result?.success === false &&
    result.provider === provider &&
    result.orderId === orderId &&
    result.status === "manual_required" &&
    result.reason === "INSUFFICIENT_PROVIDER_BALANCE"
) {

    logPayment(
        "Insufficient provider balance - manual payment required"
    );

    return failure(
        "manual_required",
        result.reason
    );
}


if (
  isSawa &&
  result?.status === "completed"
) {
  return await requireVerification(
    "UNEXPECTED_SAWA_COMPLETED_STATUS"
  );
}



      // =====================================
      // 12. Validate completed payment
      // =====================================

      if (
        result?.success === true &&
        result.status === "completed"
      ) {

        if (
          result.provider !== provider ||
          result.orderId !== orderId ||
          result.amount !== amount ||
          result.subscriberId !== subscriber.subscriberId ||
          result.receiptNumber !== confirmation.receiptNumber ||
          result.transactionId !== confirmation.transactionId||
(
    isView &&
    (
        result.referenceType !== "internal" ||
        result.verificationMethod !== "provider_response"
    )
)
        ) {

          return await requireVerification(
            "PAYMENT_RESULT_MISMATCH"
          );
        }

        logPayment("financial payment verified");

        return {
          success: true,
          orderId,
          provider,
          status: "completed",
          amount: result.amount,

          receiptNumber:
            result.receiptNumber ?? null,

          recordNumber:
            result.recordNumber ?? null,

          referenceType:
            result.referenceType ?? "provider",

          verificationMethod:
            result.verificationMethod ?? null,
        };
      }

      // =====================================
      // 13. Unknown payment result
      // =====================================

      const reason =
        typeof result?.reason === "string" &&
        /^[A-Z0-9_]{1,80}$/.test(result.reason)
          ? result.reason
          : "CONFIRMATION_NOT_VERIFIED";

      return await requireVerification(reason);

    } catch (error) {
console.error("[Payment Engine] Failed:", {
  orderId,
  provider,
  stage,
  errorName: error.name,
  errorMessage: error.message,
  errorCode: error.code,
});

      const reason =
        `FAILED_AT_${stage.toUpperCase()}`;

      // Any failure after reservation
      // requires financial verification

      if (claimId) {
        return await requireVerification(reason);
      }

      const uncertain =
        Boolean(existing) ||
        [
          "initialization",
          "provider_selection",
          "subscriber_guard",
          "preparation_reservation",
          "submit_preparation",
          "confirmation",
        ].includes(stage);

      return failure(
        uncertain
          ? "verification_required"
          : "manual_required",

        reason
      );

    } finally {

      // Close current provider session only

      if (session) {

        await removeHttpSession(provider)
          .catch((error) => {

            console.error(
              `[${provider}] Session cleanup failed:`,
              error.name
            );

          });
      }
    }
  });

  logPayment(
    `finished: ${result.status}${
      result.reason
        ? ` (${result.reason})`
        : ""
    }`
  );

  return result;
};

// =============================================
// Read payment status
// =============================================

const getPaymentStatus = async (orderId) => {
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
    stage: payment.stage,
    reason: payment.reason ?? null,
    amount: payment.amount,

    receiptNumber:
      payment.receipt_number ?? null,

    recordNumber:
      payment.record_number ?? null,
      referenceType:
    payment.reference_type ?? "provider",

verificationMethod:
    payment.verification_method ?? null,
      
  };
};

  return { executePayment, getPaymentStatus };
}

export const { executePayment, getPaymentStatus } = createPaymentEngine();
