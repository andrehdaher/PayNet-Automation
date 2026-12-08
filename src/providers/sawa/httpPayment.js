import * as cheerio from "cheerio";

import { formatSawaPhone } from "./httpSearch.js";

import {
    confirmWithGuard,
} from "../../services/paymentGuard.js";

const SAWA_ORIGIN = "http://sp.sawaisp.sy";

const PAYMENT_PATH = "/charge_balance_to_customer";

const preparedRequests = new WeakMap();

const confirmationRequests = new WeakMap();

// =========================================
// 1. Validate authenticated session
// =========================================

function validateSession(session, config) {

    if (
        config?.id !== "sawa" ||
        config.allowInsecureHttp !== true ||
        session?.provider !== "sawa" ||
        session.url !== config.url ||
        session.authenticated !== true ||
        !session.client
    ) {
        throw new Error("Invalid SAWA session");
    }

    const url = new URL(config.url);

    if (
        url.origin !== SAWA_ORIGIN ||
        url.username ||
        url.password
    ) {
        throw new Error("Invalid SAWA URL");
    }
}

// =========================================
// 2. Prepare payment
// =========================================

export async function prepareHttpPayment({
    session,
    config,
    searchResult,
    phone,
    amount,
}) {

    validateSession(session, config);

    // Validate amount

    if (
        !Number.isSafeInteger(amount) ||
        amount <= 0
    ) {
        throw new Error("Invalid payment amount");
    }

    // Validate requested subscriber

    const formattedPhone = formatSawaPhone(phone);

    if (
        searchResult?.success !== true ||
        searchResult.provider !== "sawa" ||
        searchResult.status !== "subscriber_found" ||
        searchResult.subscriber?.requestedPhone !== formattedPhone
    ) {
        throw new Error("Invalid SAWA search result");
    }

    const phoneNumber = formattedPhone.slice(2);

    const cityCode = "13";

    // =====================================
    // 3. Load payment form
    // =====================================

    console.log("[Sawa] Opening payment page");

    const response = await session.client.get(
        PAYMENT_PATH,
        {
            maxRedirects: 0,
            maxRetries: 0,
        }
    );

    console.log(
        "[Sawa] Payment page status:",
        response.status()
    );

    if (response.status() !== 200) {
        throw new Error("SAWA payment page unavailable");
    }

    const html = await response.text();

    const $ = cheerio.load(html);

    const form = $("#from_charge_balance_to_customer");

    if (form.length !== 1) {
        throw new Error("SAWA payment form not found");
    }

    const action = new URL(
        form.attr("action") || "",
        SAWA_ORIGIN
    );

    if (
        form.attr("method")?.toLowerCase() !== "post" ||
        action.href !== `${SAWA_ORIGIN}${PAYMENT_PATH}`
    ) {
        throw new Error("Invalid SAWA payment form");
    }

    // =====================================
    // 4. Extract CSRF token
    // =====================================

    const tokenField = form.find(
        'input[name="_token"]'
    );

    const csrfToken = tokenField.val();

    if (
        tokenField.length !== 1 ||
        typeof csrfToken !== "string" ||
        !csrfToken.trim()
    ) {
        throw new Error("SAWA payment CSRF token missing");
    }

    // =====================================
    // 5. Validate payment fields
    // =====================================

    const requiredFields = [
        "phone_number",
        "city_code",
        "amount",
        "amount_raw",
        "amount_confirmation",
        "amount_confirmation_raw",
    ];

    for (const field of requiredFields) {

        if (
            form.find(`[name="${field}"]`).length !== 1
        ) {
            throw new Error(
                `Missing SAWA payment field: ${field}`
            );
        }
    }

    const cityOption = form.find(
        'select[name="city_code"] option[value="13"]'
    );

    if (cityOption.length !== 1) {
        throw new Error("SAWA city code not verified");
    }

    // Note appears outside the main form

    if ($('input[name="note"]').length !== 1) {
        throw new Error("SAWA note field not found");
    }

    // =====================================
    // 6. Build payment payload
    // =====================================

    const amountValue = String(amount);

    const data = Object.freeze({

        _token: csrfToken,

        phone_number: phoneNumber,

        city_code: cityCode,

        amount: amountValue,

        amount_raw: amountValue,

        amount_confirmation: amountValue,

        amount_confirmation_raw: amountValue,

        note: "AeD",
    });

    


const prepared = Object.freeze({

  success: true,

  provider: "sawa",

  status: "payment_prepared",

  subscriberId: formattedPhone,

  phone: phoneNumber,

  cityCode,

  amount,

  identityVerified: false,

  dryRun: true,

  method: "POST",

  path: PAYMENT_PATH,
});

    preparedRequests.set(prepared, {
        session,
        data,
    });

    

    console.log("[Sawa] Payment prepared");

    return prepared;
}


// =========================================
// Validate SAWA payment response
// =========================================



export function validatePaymentResponse(
    httpStatus,
    html
) {

    const failure = {
        success: false,
        provider: "sawa",
        status: "verification_required",
        reason: "PAYMENT_NOT_VERIFIED",
    };

    // =========================================
    // 1. Validate HTTP response
    // =========================================

    if (
        httpStatus !== 200 ||
        typeof html !== "string" ||
        !html.trim()
    ) {
        return failure;
    }

    const $ = cheerio.load(html);

    // =========================================
    // 2. Check session
    // =========================================

    const hasLoginForm =
        $('input[name="username"]').length > 0 &&
        $('input[name="password"]').length > 0;

    if (hasLoginForm) {
        return {
            ...failure,
            reason: "SESSION_EXPIRED",
        };
    }

    // =========================================
    // 3. Extract provider notifications
    // =========================================

    const matches = [];

    const pattern =
        /^[ \t]*var[ \t]+messages_notification[ \t]*=[ \t]*(\[[^\r\n]*\])[ \t]*;\s*jQuery\.each\s*\(\s*messages_notification\s*,/gm;

    $("script:not([src])").each((_, element) => {

        const script = $(element).html() || "";

        for (const match of script.matchAll(pattern)) {
            matches.push(match[1]);
        }
    });

    if (matches.length !== 1) {

        console.warn(
            "[Sawa] Notification data not verified"
        );

        return {
            ...failure,
            reason: "NOTIFICATION_DATA_NOT_VERIFIED",
        };
    }

    // =========================================
    // 4. Parse JSON and decode Unicode
    // =========================================

    let notifications;

    try {

        notifications = JSON.parse(matches[0]);

    } catch {

        return {
            ...failure,
            reason: "INVALID_NOTIFICATION_JSON",
        };
    }

    if (
        !Array.isArray(notifications) ||
        notifications.length === 0
    ) {
        return {
            ...failure,
            reason: "EMPTY_PROVIDER_NOTIFICATION",
        };
    }

    // =========================================
    // 5. Validate notification structure
    // =========================================

    const validTypes = [
        "message_success",
        "message_error",
        "message_warning",
        "message_info",
    ];

    const valid = notifications.every(message =>
        message &&
        typeof message === "object" &&
        validTypes.includes(message.message_type) &&
        typeof message.message_text === "string" &&
        message.message_text.trim()
    );

    if (!valid) {
        return {
            ...failure,
            reason: "INVALID_PROVIDER_NOTIFICATION",
        };
    }

    const messages = notifications.map(message => ({

        type: message.message_type,

        text: message.message_text
            .replace(/\s+/g, " ")
            .trim(),
    }));

    console.log(
        "[Sawa] Notification types:",
        messages.map(message => message.type)
    );

    // =========================================
    // 6. Classify provider messages
    // =========================================

    const successes = messages.filter(
        message =>
            message.type === "message_success"
    );

    const errors = messages.filter(
        message =>
            message.type === "message_error"
    );

    const warnings = messages.filter(
        message =>
            message.type === "message_warning"
    );

    // Reject ambiguous responses

    if (messages.length !== 1) {
        return {
            ...failure,
            reason: "AMBIGUOUS_PROVIDER_NOTIFICATIONS",
        };
    }

    // =========================================
    // 7. Handle provider errors
    // =========================================

if (errors.length > 0) {

    const retryRestricted = errors.some(
        message =>
            message.text.includes(
                "خطأ في عملية شحن الرصيد"
            ) &&
            message.text.includes(
                "إعادة المحاولة بعد"
            )
    );

    // SAWA explicitly rejected the current request

    if (retryRestricted) {

        console.warn(
            "[Sawa] Payment rejected - manual review required"
        );

        return {
            success: false,
            provider: "sawa",
            status: "manual_required",
            reason: "PROVIDER_RETRY_RESTRICTED",
            providerRejected: true,
        };
    }

    return {
        ...failure,
        reason: "PROVIDER_ERROR",
    };
}


    // =========================================
    // 8. Handle provider warnings
    // =========================================

    if (warnings.length > 0) {

        console.warn(
            "[Sawa] Provider returned warning"
        );

        return {
            ...failure,
            reason: "PROVIDER_WARNING",
        };
    }

    // =========================================
    // 9. Verify successful payment acceptance
    // =========================================

    if (
        successes.length === 1 &&
        successes[0].text.includes(
            "تم تسجيل طلبك بنجاح"
        ) &&
        !/خطأ|خطا/.test(successes[0].text)
    ) {

        console.log(
            "[Sawa] Provider accepted payment"
        );

        return {

            success: true,

            provider: "sawa",

            status: "payment_accepted",

            receiptNumber: null,

            recordNumber: null,

            verificationMethod:
                "provider_response",

            providerAcceptanceOnly: true,

            acceptedAt: new Date(),
        };
    }

    // =========================================
    // 10. Unknown result
    // =========================================

    return {
        ...failure,
        reason: "UNKNOWN_PROVIDER_MESSAGE",
    };
}

export function submitHttpPayment({
    session,
    config,
    prepared,
    orderId,
}) {

    validateSession(session, config);

    if (
        typeof orderId !== "string" ||
        !orderId.trim() ||
        orderId !== orderId.trim() ||
        orderId.length > 128
    ) {
        throw new Error("Invalid SAWA order ID");
    }

    const saved = preparedRequests.get(prepared);

    if (
        !saved ||
        saved.session !== session ||
        prepared.success !== true ||
        prepared.provider !== "sawa" ||
        prepared.status !== "payment_prepared"
    ) {
        throw new Error("Invalid SAWA prepared payment");
    }

    const internalReference = `SAWA-${orderId}`;

    const subscriberId =
        `${prepared.cityCode}${prepared.phone}`;

    const confirmation = Object.freeze({

        success: true,

        provider: "sawa",

        status: "awaiting_confirmation",

        subscriberId,

        phone: prepared.phone,

        amount: prepared.amount,

        fee: 0,

        total: prepared.amount,

        receiptNumber: internalReference,

        transactionId: internalReference,

        referenceType: "internal",

        identityVerified: false,
    });

    confirmationRequests.set(confirmation, {

        session,

        orderId,

        data: saved.data,
    });

    preparedRequests.delete(prepared);

    console.log(
        "[Sawa] Payment awaiting confirmation"
    );

    return confirmation;
}



export async function confirmHttpPayment({
    session,
    config,
    store,
    orderId,
    claimId,
    confirmation,
    sendPayment,
}) {

    validateSession(session, config);

    const saved = confirmationRequests.get(
        confirmation
    );

    if (
        !saved ||
        saved.session !== session ||
        saved.orderId !== orderId ||
        typeof sendPayment !== "function"
    ) {
        throw new Error("Invalid SAWA confirmation");
    }

    confirmationRequests.delete(confirmation);

    return confirmWithGuard({

        store,

        orderId,

        claimId,

        provider: "sawa",

        phone: confirmation.phone,

        confirmation,

        sendAndVerify: async () => {

            validateSession(session, config);

            const response = await sendPayment(
                PAYMENT_PATH,
                {
                    form: saved.data,

                    maxRedirects: 0,

                    maxRetries: 0,
                }
            );

const html = await response.text();

const $ = cheerio.load(html);

const location =
    response.headers()["location"] ?? null;

// =========================================
// Inspect payment response
// =========================================

console.log("[Sawa] Payment response details:", {
    status: response.status(),

    contentType:
        response.headers()["content-type"],

    hasRedirect: Boolean(location),

    redirectPath: location
        ? new URL(location, SAWA_ORIGIN).pathname
        : null,

    htmlLength: html.length,

    pageTitle: $("title").text().trim(),

    successCount: $(".alert-success").length,

    successMessage:
        $(".alert-success").text().trim(),

    errorCount:
        $(".alert-danger, .alert-error").length,

    errorMessage:
        $(".alert-danger, .alert-error").text().trim(),

    warningMessage:
        $(".alert-warning").text().trim(),

    validationMessage:
        $(".invalid-feedback, .help-block")
            .text()
            .trim(),

    hasLoginForm:
        $('input[name="username"]').length > 0 &&
        $('input[name="password"]').length > 0,
});

// =========================================
// Validate payment response
// =========================================

const result = validatePaymentResponse(
    response.status(),
    html
);

console.log("[Sawa] Payment validation result:", {
    success: result.success,
    status: result.status,
    reason: result.reason,
});

            if (result.success !== true) {
                return result;
            }

            return {

                ...result,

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
            };
        },
    });
}