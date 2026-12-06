export const confirmWithGuard = async ({
  store,
  orderId,
  claimId,
  provider,
  confirmation,
  sendAndVerify,
  phone = null,
}) => {

  // ==========================================
  // 1. Validate payment identity
  // ==========================================

  const validString = (value) =>
    typeof value === "string" &&
    value.trim().length > 0 &&
    value === value.trim();

  if (
    ![orderId, claimId, provider].every(validString)
  ) {
    throw new Error("Invalid payment identity");
  }

  // ==========================================
  // 2. Validate confirmation
  // ==========================================

  if (
    confirmation?.success !== true ||
    confirmation.status !== "awaiting_confirmation"
  ) {
    throw new Error("Invalid payment confirmation");
  }

  if (confirmation.provider !== provider) {
    throw new Error("Confirmation provider mismatch");
  }

  if (
    typeof confirmation.subscriberId !== "string" ||
    !/^\d+$/.test(confirmation.subscriberId)
  ) {
    throw new Error("Invalid subscriber ID");
  }

  if (
    !Number.isSafeInteger(confirmation.amount) ||
    confirmation.amount <= 0
  ) {
    throw new Error("Invalid confirmation amount");
  }

  if (
    confirmation.fee !== 0 ||
    confirmation.total !== confirmation.amount
  ) {
    throw new Error("Invalid confirmation totals");
  }

  if (
    !validString(confirmation.receiptNumber) ||
    !validString(confirmation.transactionId) ||
    confirmation.receiptNumber !== confirmation.transactionId
  ) {
    throw new Error("Invalid transaction reference");
  }
  const isInternalReference = provider === "view";

if (
    isInternalReference &&
    (
        confirmation.receiptNumber !== `VIEW-${orderId}` ||
        confirmation.referenceType !== "internal"
    )
) {
    throw new Error("Invalid VIEW internal reference");
}

  if (typeof sendAndVerify !== "function") {
    throw new Error("Invalid confirmation handler");
  }

  // Preserve expected financial information

  const expected = Object.freeze({
    provider,
    subscriberId: confirmation.subscriberId,
    amount: confirmation.amount,
    receiptNumber: confirmation.receiptNumber,
    transactionId: confirmation.transactionId,
  });

  // ==========================================
  // 3. Reserve final confirmation
  // ==========================================

  const reservation = await store.reserveConfirmation({
    orderId,
    claimId,
    ...expected,
    phone,
  });

  if (reservation?.allowed !== true) {

    console.warn("[Payment Guard] Payment blocked:", {
      orderId,
      provider,
      reason: reservation?.reason,
    });

    return {
      success: false,
      status: "blocked",
      provider,
      orderId,

      reason:
        reservation?.reason || "RESERVATION_NOT_ALLOWED",

      existingStatus:
        reservation?.status ?? null,
    };
  }

  console.log("[Payment Guard] Confirmation reserved:", {
    orderId,
    provider,
  });

  let stage = "SEND_AND_VERIFY";

  try {

    // ========================================
    // 4. Send financial confirmation
    // ========================================

    const result = await sendAndVerify();
    // Handle confirmed provider rejection

if (
    provider === "view" &&
    result?.success === false &&
    result.provider === provider &&
    result.status === "manual_required" &&
    result.reason === "INSUFFICIENT_PROVIDER_BALANCE"
) {

    stage = "SAVE_MANUAL_REQUIRED";

    await store.markManualRequired({
        orderId,

        claimId,

        provider,

        subscriberId: expected.subscriberId,

        amount: expected.amount,

        reason: result.reason,
    });

    console.warn(
        "[Payment Guard] Insufficient provider balance:",
        {
            orderId,
            provider,
        }
    );

    return {
        success: false,

        orderId,

        provider,

        status: "manual_required",

        reason: result.reason,
    };
}

    // ========================================
    // 5. Validate financial result
    // ========================================

    stage = "VALIDATE_RECEIPT";
if (
    result?.success !== true ||
    result.status !== "completed" ||
    result.provider !== expected.provider ||
    result.subscriberId !== expected.subscriberId ||
    result.amount !== expected.amount ||
    result.receiptNumber !== expected.receiptNumber ||
    result.transactionId !== expected.transactionId ||
    (
        isInternalReference &&
        (
            result.referenceType !== "internal" ||
            result.verificationMethod !== "provider_response"
        )
    )
) {
    throw new Error("Invalid verified payment result");
}    // ========================================
    // 6. Save completed payment
    // ========================================

    stage = "SAVE_COMPLETED";

    await store.markCompleted(
      orderId,
      result,
      claimId
    );

    console.log("[Payment Guard] Payment completed:", {
      orderId,
      provider,
    });

    return {
      ...result,
      orderId,
      provider,
    };

  } catch (error) {

    // ========================================
    // 7. Handle uncertain result
    // ========================================

    const reason = `${stage}_FAILED`;

    console.error("[Payment Guard] Failed:", {
      orderId,
      provider,
      stage,
      errorName: error.name,
      reason,
    });

    try {

      await store.markVerificationRequired(
        orderId,
        reason,
        claimId
      );

      console.warn(
        "[Payment Guard] Verification required:",
        {
          orderId,
          provider,
          reason,
        }
      );

    } catch (storageError) {

      console.error(
        "[Payment Guard] Cannot save verification status:",
        {
          orderId,
          provider,
          errorName: storageError.name,
        }
      );
    }

    return {
      success: false,
      status: "verification_required",
      orderId,
      provider,
      reason,
    };
  }
};