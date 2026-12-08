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

  // ==========================================
  // Validate internal references
  // ==========================================

  const isInternalReference =
    ["view", "sawa"].includes(provider);

  if (
    isInternalReference &&
    (
      confirmation.receiptNumber !==
        `${provider.toUpperCase()}-${orderId}` ||
      confirmation.referenceType !== "internal"
    )
  ) {
    throw new Error("Invalid internal reference");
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

    // ========================================
    // 5. Handle SAWA payment acceptance
    // ========================================

    if (
      provider === "sawa" &&
      result?.success === true &&
      result.status === "payment_accepted"
    ) {

      stage = "VALIDATE_ACCEPTANCE";

      if (
        result.provider !== expected.provider ||
        result.subscriberId !== expected.subscriberId ||
        result.amount !== expected.amount ||
        result.receiptNumber !== expected.receiptNumber ||
        result.transactionId !== expected.transactionId ||
        result.referenceType !== "internal" ||
        result.verificationMethod !== "provider_response" ||
        result.providerAcceptanceOnly !== true
      ) {
        throw new Error("Invalid SAWA acceptance result");
      }

      stage = "SAVE_ACCEPTANCE";

      await store.markProviderAccepted({
        orderId,
        claimId,
        ...expected,
      });

      console.log("[Payment Guard] SAWA payment accepted:", {
        orderId,
        provider,
      });

      return {
        ...result,
        orderId,
        provider,
      };
    }

// ==========================================
// Handle SAWA restricted payment
// ==========================================

if (
    provider === "sawa" &&
    result?.success === false &&
    result.provider === provider &&
    result.status === "manual_required" &&
    result.reason === "PROVIDER_RETRY_RESTRICTED" &&
    result.providerRejected === true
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

    console.log("[Payment Guard] SAWA manual required:", {
        orderId,
        provider,
        reason: result.reason,
    });

    return {
        success: false,
        orderId,
        provider,
        status: "manual_required",
        reason: result.reason,
        providerRejected: true,
    };
}



    // SAWA must not bypass the acceptance flow

    if (provider === "sawa") {

      stage = "VALIDATE_ACCEPTANCE";

      throw new Error("SAWA payment not accepted");
    }

    // ========================================
    // 6. Handle VIEW insufficient balance
    // ========================================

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
    // 7. Validate financial result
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
    }

    // ========================================
    // 8. Save completed payment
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
    // 9. Handle uncertain result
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