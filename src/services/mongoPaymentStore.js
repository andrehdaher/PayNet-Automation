import { randomUUID } from "node:crypto";

import AutomationPayment from "../models/AutomationPayment.js";

const unresolvedStatuses = [
  "processing",
  "confirming",
  "verification_required",
];

const validString = (value) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value === value.trim();

export function createMongoPaymentStore() {

  // =====================================
  // 1. Find existing payment
  // =====================================

  const getPayment = async (orderId) => {

    return AutomationPayment.findOne({
      order_id: orderId,
    }).lean();

  };

  // =====================================
  // 2. Find unresolved subscriber payment
  // =====================================

  const getUnresolvedPayment = async (
    provider,
    subscriberId
  ) => {

    if (
      !validString(provider) ||
      !validString(subscriberId)
    ) {
      throw new Error("Invalid subscriber identity");
    }

    return AutomationPayment.findOne({
      provider,

      subscriber_id: subscriberId,

      status: {
        $in: unresolvedStatuses,
      },

    }).lean();
  };

  // =====================================
  // 3. Reserve payment before preparation
  // =====================================

  const reservePreparation = async ({
    orderId,
    provider,
    subscriberId,
    amount,
    phone = null,
    notes = "AeD",
  }) => {

    if (
      ![orderId, provider, subscriberId].every(validString) ||
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      throw new Error("Invalid payment details");
    }

    const claimId = randomUUID();

    try {

      await AutomationPayment.create({

        order_id: orderId,

        provider,

        claim_id: claimId,

        subscriber_id: subscriberId,

        phone,

        amount,

        notes,

        status: "processing",

        stage: "preparation_reserved",

        started_at: new Date(),

      });

      console.log(
        "[Mongo Payment Store] Preparation reserved:",
        { orderId, provider }
      );

      return {
        allowed: true,
        status: "processing",
        claimId,
      };

    } catch (error) {

      if (error.code !== 11000) {
        throw error;
      }

      const existing = await getPayment(orderId);

      if (existing) {

        if (
          existing.provider !== provider ||
          existing.subscriber_id !== subscriberId ||
          existing.amount !== amount
        ) {
          return {
            allowed: false,
            reason: "ORDER_ID_CONFLICT",
          };
        }

        return {
          allowed: false,
          reason: "ORDER_ALREADY_EXISTS",
          status: existing.status,
        };
      }

      return {
        allowed: false,
        reason: "PAYMENT_RESERVATION_CONFLICT",
      };
    }
  };

  // =====================================
  // 4. Reserve final confirmation
  // =====================================

  const reserveConfirmation = async ({
    orderId,
    claimId,
    provider,
    subscriberId,
    amount,
    receiptNumber,
    transactionId,
  }) => {

    const values = [
      orderId,
      claimId,
      provider,
      subscriberId,
      receiptNumber,
      transactionId,
    ];

    if (
      !values.every(validString) ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      receiptNumber !== transactionId
    ) {
      throw new Error("Invalid confirmation details");

    }
const isInternalReference =
    ["view", "sawa"].includes(provider);

if (
    isInternalReference &&
    receiptNumber !== `${provider.toUpperCase()}-${orderId}`
) {
    throw new Error("Invalid internal reference");
}

const referenceType = isInternalReference
    ? "internal"
    : "provider";
    try {

      const result = await AutomationPayment.updateOne(
        {
          order_id: orderId,

          claim_id: claimId,

          provider,

          subscriber_id: subscriberId,

          amount,

          status: "processing",
        },
        {
          $set: {

            receipt_number: receiptNumber,

            transaction_id: transactionId,


            reference_type: referenceType,


            status: "confirming",

            stage: "confirmation",

            reason: null,
          },
        },
        {
          runValidators: true,
        }
      );

      if (result.modifiedCount !== 1) {

        return {
          allowed: false,
          reason: "INVALID_PAYMENT_RESERVATION",
        };
      }

      console.log(
        "[Mongo Payment Store] Confirmation reserved:",
        { orderId, provider }
      );

      return {
        allowed: true,
        status: "confirming",
      };

    } catch (error) {

      if (error.code !== 11000) {
        throw error;
      }

      return {
        allowed: false,
        reason: "DUPLICATE_TRANSACTION_REFERENCE",
      };
    }
  };

  // =====================================
  // 5. Mark verification required
  // =====================================

  const markVerificationRequired = async (
    orderId,
    reason,
    claimId
  ) => {

    if (
      !validString(orderId) ||
      !validString(claimId)
    ) {
      throw new Error("Invalid payment claim");
    }

    const safeReason =
      typeof reason === "string" &&
      /^[A-Z0-9_]{1,80}$/.test(reason)
        ? reason
        : "PAYMENT_NOT_VERIFIED";

    const result = await AutomationPayment.updateOne(
      {
        order_id: orderId,

        claim_id: claimId,

        status: {
          $in: [
            "processing",
            "confirming",
          ],
        },
      },
      {
        $set: {
          status: "verification_required",

          reason: safeReason,
        },
      },
      {
        runValidators: true,
      }
    );

    if (result.modifiedCount !== 1) {

      const existing = await AutomationPayment.findOne({
        order_id: orderId,
        claim_id: claimId,
      }).lean();

      // Already marked for verification

      if (
        existing?.status === "verification_required"
      ) {
        return existing;
      }

      throw new Error("Invalid payment state");
    }

    return getPayment(orderId);
  };

  // =====================================
  // 6. Save successful payment
  // =====================================

  const markCompleted = async (
    orderId,
    receipt,
    claimId
  ) => {

    if (
      !validString(claimId) ||
      receipt?.success !== true ||
      receipt.status !== "completed" ||
      !validString(receipt.provider) ||
      !validString(receipt.subscriberId) ||
      !validString(receipt.receiptNumber) ||
      !validString(receipt.transactionId) ||
      !Number.isSafeInteger(receipt.amount) ||
      receipt.amount <= 0
    ) {
      throw new Error("Invalid payment receipt");
    }

    const isInternalReference =
    receipt.provider === "view";

if (
    isInternalReference &&
    (
        receipt.receiptNumber !== `VIEW-${orderId}` ||
        receipt.transactionId !== `VIEW-${orderId}` ||
        receipt.referenceType !== "internal" ||
        receipt.verificationMethod !== "provider_response"
    )
) {
    throw new Error("Invalid VIEW payment result");
}

const verificationMethod = isInternalReference
    ? "provider_response"
    : "provider_receipt";


    const result = await AutomationPayment.updateOne(
      {
        order_id: orderId,

        claim_id: claimId,

        status: "confirming",

        provider: receipt.provider,

        subscriber_id: receipt.subscriberId,

        amount: receipt.amount,

        receipt_number: receipt.receiptNumber,

        transaction_id: receipt.transactionId,
        ...(isInternalReference
    ? { reference_type: "internal" }
    : {}),
      },
      {
        $set: {

          status: "completed",

          stage: "completed",

          reason: null,
              verification_method: verificationMethod,


          record_number: receipt.recordNumber ?? null,

          completed_at: new Date(),
        },
      },
      {
        runValidators: true,
      }
    );

    if (result.modifiedCount !== 1) {
      throw new Error("Payment receipt mismatch");
    }

    console.log(
      "[Mongo Payment Store] Completed:",
      {
        orderId,
        provider: receipt.provider,
      }
    );

    return getPayment(orderId);
  };

  // =====================================
  // 7. Reconcile successful payment
  // =====================================

  const markReconciledCompleted = async (
    orderId,
    receipt
  ) => {

    if (
      receipt?.success !== true ||
      receipt.status !== "completed" ||
      !validString(receipt.provider) ||
      !validString(receipt.subscriberId) ||
      !validString(receipt.receiptNumber) ||
      !validString(receipt.transactionId) ||
      !validString(receipt.recordNumber) ||
      !Number.isSafeInteger(receipt.amount) ||
      receipt.amount <= 0
    ) {
      throw new Error("Invalid reconciled receipt");
    }

    const result = await AutomationPayment.updateOne(
      {
        order_id: orderId,

        status: "verification_required",

        provider: receipt.provider,

        subscriber_id: receipt.subscriberId,

        amount: receipt.amount,

        receipt_number: receipt.receiptNumber,

        transaction_id: receipt.transactionId,
      },
      {
        $set: {

          status: "completed",

          stage: "reconciled",

          reason: null,

          record_number: receipt.recordNumber,

          completed_at: new Date(),
        },
      },
      {
        runValidators: true,
      }
    );

    if (result.modifiedCount !== 1) {
      throw new Error(
        "Reconciled payment receipt mismatch"
      );
    }

    return getPayment(orderId);
  };


  
const markManualRequired = async ({
    orderId,
    claimId,
    provider,
    subscriberId,
    amount,
    reason,
}) => {

    const isViewRejection =
        provider === "view" &&
        reason === "INSUFFICIENT_PROVIDER_BALANCE";

    const isSawaRejection =
        provider === "sawa" &&
        reason === "PROVIDER_RETRY_RESTRICTED";

    if (
        ![orderId, claimId, subscriberId].every(validString) ||
        (!isViewRejection && !isSawaRejection) ||
        !Number.isSafeInteger(amount) ||
        amount <= 0
    ) {
        throw new Error(
            "Invalid manual payment transition"
        );
    }

    const reference =
        `${provider.toUpperCase()}-${orderId}`;

    const result = await AutomationPayment.updateOne(
        {
            order_id: orderId,

            claim_id: claimId,

            provider,

            subscriber_id: subscriberId,

            amount,

            status: "confirming",

            reference_type: "internal",

            receipt_number: reference,

            transaction_id: reference,
        },
        {
            $set: {

                status: "manual_required",

                stage: "provider_rejected",

                reason,
            },
        },
        {
            runValidators: true,
        }
    );

    if (result.modifiedCount !== 1) {
        throw new Error(
            "Cannot save manual payment status"
        );
    }

    console.log(
        "[Mongo Payment Store] Manual payment required:",
        {
            orderId,
            provider,
            reason,
        }
    );
};




const markProviderAccepted = async ({
    orderId,
    claimId,
    provider,
    subscriberId,
    amount,
    receiptNumber,
    transactionId,
}) => {

    if (
        provider !== "sawa" ||
        ![orderId, claimId, subscriberId].every(validString) ||
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        receiptNumber !== `SAWA-${orderId}` ||
        transactionId !== receiptNumber
    ) {
        throw new Error("Invalid SAWA acceptance");
    }

    const result = await AutomationPayment.updateOne(
        {
            order_id: orderId,
            claim_id: claimId,
            provider,
            subscriber_id: subscriberId,
            amount,
            receipt_number: receiptNumber,
            transaction_id: transactionId,
            reference_type: "internal",
            status: "confirming",
        },
        {
            $set: {

                status: "verification_required",

                stage: "provider_accepted",

                reason: "PROVIDER_ACCEPTED_PENDING",

                verification_method: "provider_response",
            },
        },
        {
            runValidators: true,
        }
    );

    if (result.modifiedCount !== 1) {
        throw new Error("Cannot save SAWA acceptance");
    }

    console.log(
        "[Mongo Payment Store] SAWA payment accepted:",
        { orderId, provider }
    );
};


  // =====================================
  // Export methods
  // =====================================

  return {
    getPayment,

    getUnresolvedPayment,

    reservePreparation,

    reserveConfirmation,

    markVerificationRequired,

    markCompleted,
    markReconciledCompleted,
    markManualRequired,
    markProviderAccepted,
  };
}