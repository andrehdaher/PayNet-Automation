import AutomationPayment from "../models/AutomationPayment.js";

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
      typeof subscriberId !== "string" ||
      !subscriberId.trim()
    ) {
      throw new Error("Invalid subscriber ID");
    }

    return AutomationPayment.findOne({
      provider,
      subscriber_id: subscriberId,

      status: {
        $in: [
          "confirming",
          "verification_required",
        ],
      },
    }).lean();
  };

  // =====================================
  // 3. Reserve payment
  // =====================================

  const reserveConfirmation = async ({
    orderId,
    provider,
    subscriberId,
    amount,
    receiptNumber,
    transactionId,
    phone = null,
    notes = "AeD",
  }) => {

    const values = [
      orderId,
      provider,
      subscriberId,
      receiptNumber,
      transactionId,
    ];

    if (
      !values.every(
        (value) =>
          typeof value === "string" &&
          value.trim() &&
          value === value.trim()
      ) ||
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      throw new Error("Invalid payment details");
    }

    try {
      await AutomationPayment.create({
        order_id: orderId,
        provider,
        subscriber_id: subscriberId,
        phone,
        amount,
        notes,

        receipt_number: receiptNumber,
        transaction_id: transactionId,

        status: "confirming",
        stage: "confirmation",
        started_at: new Date(),
      });

      console.log(
        "[Mongo Payment Store] Payment reserved:",
        orderId
      );

      return {
        allowed: true,
        status: "confirming",
      };

    } catch (error) {

      // Duplicate key error
      if (error.code !== 11000) {
        throw error;
      }

      const existing = await getPayment(orderId);

      if (!existing) {
        return {
          allowed: false,
          reason: "PAYMENT_RESERVATION_CONFLICT",
        };
      }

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
  };

  // =====================================
  // 4. Mark verification required
  // =====================================

  const markVerificationRequired = async (
    orderId,
    reason = "CONFIRMATION_NOT_VERIFIED"
  ) => {

    const result = await AutomationPayment.updateOne(
      {
        order_id: orderId,
        status: "confirming",
      },
      {
        $set: {
          status: "verification_required",
          reason,
        },
      },
      {
        runValidators: true,
      }
    );

    if (result.modifiedCount !== 1) {
      throw new Error("Invalid payment state");
    }

    return getPayment(orderId);
  };

  // =====================================
  // 5. Save successful payment
  // =====================================

  const markCompleted = async (orderId, receipt) => {

    if (
      receipt?.success !== true ||
      receipt.status !== "completed"
    ) {
      throw new Error("Invalid payment receipt");
    }

    const result = await AutomationPayment.updateOne(
      {
        order_id: orderId,
        status: "confirming",

        provider: receipt.provider,
        subscriber_id: receipt.subscriberId,
        amount: receipt.amount,

        receipt_number: receipt.receiptNumber,
        transaction_id: receipt.transactionId,
      },
      {
        $set: {
          status: "completed",
          stage: "completed",
          reason: null,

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
      orderId
    );

    return getPayment(orderId);
  };

  // =====================================
  // 6. Reconcile successful payment
  // =====================================

  const markReconciledCompleted = async (
    orderId,
    receipt
  ) => {

    if (
      receipt?.success !== true ||
      receipt.status !== "completed" ||
      typeof receipt.recordNumber !== "string" ||
      !receipt.recordNumber.trim()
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

  // =====================================
  // Export methods
  // =====================================

  return {
    getPayment,
    getUnresolvedPayment,
    reserveConfirmation,
    markVerificationRequired,
    markCompleted,
    markReconciledCompleted,
  };
}