import { formatViewPhone } from "./httpSearch.js";

import {
    confirmWithGuard,
} from "../../services/paymentGuard.js";

const PAYMENT_PATH = "/pos-api/api/subdsl/payment";

const VIEW_ORIGIN = "https://www.pos.view.sy";

const preparedRequests = new WeakMap();

const confirmationRequests = new WeakMap();

// =========================================
// Validate authenticated session
// =========================================

function validateSession(session) {

    if (
        session?.provider !== "view" ||
        !session.authenticated ||
        typeof session.token !== "string" ||
        !session.token.trim() ||
        !session.client
    ) {
        throw new Error("Invalid VIEW session");
    }

    const url = new URL(session.url);

    if (
        url.origin !== VIEW_ORIGIN ||
        url.username ||
        url.password
    ) {
        throw new Error("Invalid VIEW URL");
    }
}

// =========================================
// Normalize subscriber ID
// =========================================

function normalizeSubscriberId(value) {

    if (
        typeof value !== "string" &&
        !Number.isSafeInteger(value)
    ) {
        throw new Error("Invalid VIEW subscriber ID");
    }

    const id = String(value).trim();

    if (!/^\d+$/.test(id)) {
        throw new Error("Invalid VIEW subscriber ID");
    }

    return id;
}

// =========================================
// 1. Prepare payment
// =========================================

export function prepareHttpPayment({
    session,
    config,
    subscriber,
    phone,
    amount,
}) {

    validateSession(session);

    if (
        config?.id !== "view" ||
        session.url !== config.url
    ) {
        throw new Error("Invalid VIEW configuration");
    }

    if (
        !Number.isSafeInteger(amount) ||
        amount <= 0
    ) {
        throw new Error("Invalid payment amount");
    }

    if (
        typeof subscriber?.username !== "string" ||
        !subscriber.username.trim()
    ) {
        throw new Error("Invalid VIEW subscriber");
    }

    const subscriberId = normalizeSubscriberId(
        subscriber.subscriberId
    );

    const expectedPhone = formatViewPhone(phone);

    if (subscriber.phone !== expectedPhone) {
        throw new Error("Subscriber phone mismatch");
    }

    const username = subscriber.username.trim();

    const prepared = Object.freeze({
        success: true,

        provider: "view",

        status: "payment_prepared",

        subscriberId,

        username,

        phone: expectedPhone,

        amount,

        request: Object.freeze({

            method: "POST",

            path: PAYMENT_PATH,

            data: Object.freeze({
                amount,
                username,
            }),
        }),
    });

    preparedRequests.set(prepared, session);

    console.log("[View] Payment prepared");

    return prepared;
}

// =========================================
// 2. Submit local preparation
// =========================================

export function submitHttpPayment({
    session,
    prepared,
    orderId,
}) {

    validateSession(session);

    if (
        typeof orderId !== "string" ||
        !orderId.trim() ||
        orderId !== orderId.trim() ||
        orderId.length > 128
    ) {
        throw new Error("Invalid order ID");
    }

    if (
        preparedRequests.get(prepared) !== session ||
        prepared?.success !== true ||
        prepared.provider !== "view" ||
        prepared.status !== "payment_prepared"
    ) {
        throw new Error("Invalid prepared payment");
    }

    // Generate deterministic internal reference

    const internalReference = `VIEW-${orderId}`;

    const confirmation = Object.freeze({

        success: true,

        provider: "view",

        status: "awaiting_confirmation",

        subscriberId: prepared.subscriberId,

        username: prepared.username,

        phone: prepared.phone,

        amount: prepared.amount,

        fee: 0,

        total: prepared.amount,

        receiptNumber: internalReference,

        transactionId: internalReference,

        referenceType: "internal",
    });

    preparedRequests.delete(prepared);

    confirmationRequests.set(confirmation, {
        session,
        orderId,
    });

    console.log("[View] Payment awaiting confirmation");

    return confirmation;
}

// =========================================
// 3. Validate provider response
// =========================================
export function validatePaymentResponse(
    httpStatus,
    response
) {

    // Successful payment
    if (
        httpStatus === 200 &&
        response?.Message === "Successfully done" &&
        response?.Key === 1
    ) {
        return {
            success: true,
            provider: "view",
            status: "completed",
            receiptNumber: null,
            recordNumber: null,
            verificationMethod: "provider_response",
            completedAt: new Date(),
        };
    }

    // Confirmed insufficient balance rejection
    if (
        httpStatus === 422 &&
        Array.isArray(response) &&
        response.length === 1 &&
        response[0]?.field === "amount" &&
        response[0]?.message?.trim() === "رصيد غير كاف"
    ) {
        return {
            success: false,
            provider: "view",
            status: "manual_required",
            reason: "INSUFFICIENT_PROVIDER_BALANCE",
        };
    }

    // Unknown financial result
    return {
        success: false,
        provider: "view",
        status: "verification_required",
        reason: "PAYMENT_NOT_VERIFIED",
    };
}

// =========================================
// 4. Confirm financial payment
// =========================================

export async function confirmHttpPayment({
    session,
    store,
    orderId,
    claimId,
    subscriber,
    confirmation,
}) {

    validateSession(session);

    const saved = confirmationRequests.get(
        confirmation
    );

    if (
        !saved ||
        saved.session !== session ||
        saved.orderId !== orderId
    ) {
        throw new Error("Invalid VIEW confirmation");
    }

    if (
        normalizeSubscriberId(
            subscriber?.subscriberId
        ) !== confirmation.subscriberId ||
        subscriber.username?.trim() !==
            confirmation.username ||
        subscriber.phone !== confirmation.phone
    ) {
        throw new Error("VIEW subscriber mismatch");
    }

    // Prevent reuse of the same confirmation object

    confirmationRequests.delete(confirmation);

    // Execute payment through the shared guard

    return confirmWithGuard({

        store,

        orderId,

        claimId,

        provider: "view",

        phone: confirmation.phone,

        confirmation,

        sendAndVerify: async () => {

            validateSession(session);

            console.log(
                "[View] Sending financial payment"
            );

            // The only financial request

            const response = await session.client.post(
                PAYMENT_PATH,
                {
                    headers: {

                        Authorization:
                            `Bearer ${session.token}`,

                        "Content-Type":
                            "application/json",

                        Accept:
                            "application/json",
                    },

                    data: {

                        amount: confirmation.amount,

                        username:
                            confirmation.username,
                    },

                    maxRedirects: 0,

                    maxRetries: 0,

                    ignoreHTTPSErrors: false,
                }
            );

            console.log(
                "[View] Payment HTTP status:",
                response.status()
            );

            const body = await response.json();

            const result = validatePaymentResponse(
                response.status(),
                body
            );

            if (result.success !== true) {
                return result;
            }

            console.log(
                "[View] Provider confirmed payment"
            );

            return {

                ...result,

                provider: "view",

                subscriberId:
                    confirmation.subscriberId,

                amount:
                    confirmation.amount,

                receiptNumber:
                    confirmation.receiptNumber,

                transactionId:
                    confirmation.transactionId,

                referenceType: "internal",

                verificationMethod:
                    "provider_response",

                recordNumber: null,
            };
        },
    });
}