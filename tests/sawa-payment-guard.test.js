import assert from "node:assert/strict";

import {
    prepareHttpPayment,
    submitHttpPayment,
    confirmHttpPayment,
} from "../src/providers/sawa/httpPayment.js";

// =========================================
// Mock HTML
// =========================================

const paymentFormHtml = `
<form
    id="from_charge_balance_to_customer"
    method="POST"
    action="http://sp.sawaisp.sy/charge_balance_to_customer"
>
    <input type="hidden" name="_token" value="TEST_CSRF_TOKEN">

    <input name="phone_number">

    <select name="city_code">
        <option value="13">013</option>
    </select>

    <input name="amount">

    <input name="amount_raw">

    <input name="amount_confirmation">

    <input name="amount_confirmation_raw">

    <input name="note">
</form>
`;

const successHtml = `
<div class="alert alert-success">
    تم تسجيل طلبك بنجاح
</div>
`;

// =========================================
// Test runner
// =========================================

async function runTest({
    allowed = true,
    responseHtml = successHtml,
    responseStatus = 200,
    networkFailure = false,
    storageFailure = false,
} = {}) {

    let requests = 0;

    let savedStatus = null;

    let reserved = false;

    const orderId = "test-sawa-order-001";

    const claimId = "test-sawa-claim-001";

    const reference = `SAWA-${orderId}`;

    // =====================================
    // 1. Provider config
    // =====================================

    const config = {

        id: "sawa",

        url: "http://sp.sawaisp.sy/",

        allowInsecureHttp: true,
    };

    // =====================================
    // 2. Mock HTTP session
    // =====================================

    const session = {

        provider: "sawa",

        url: config.url,

        authenticated: true,

        client: {

            get: async (path, options) => {

                assert.equal(
                    path,
                    "/charge_balance_to_customer"
                );

                assert.equal(options.maxRetries, 0);

                return {

                    status: () => 200,

                    text: async () => paymentFormHtml,
                };
            },

            post: async () => {

                throw new Error(
                    "Unexpected direct POST request"
                );
            },
        },
    };

    // =====================================
    // 3. Mock payment sender
    // =====================================

    const sendPayment = async (path, options) => {

        assert.equal(reserved, true);

        requests++;

        assert.equal(
            path,
            "/charge_balance_to_customer"
        );

        assert.equal(
            options.form.phone_number,
            "1234567"
        );

        assert.equal(
            options.form.city_code,
            "13"
        );

        assert.equal(options.form.amount, "1");

        assert.equal(options.form.amount_raw, "1");

        assert.equal(
            options.form.amount_confirmation,
            "1"
        );

        assert.equal(
            options.form.amount_confirmation_raw,
            "1"
        );

        assert.equal(
            options.form._token,
            "TEST_CSRF_TOKEN"
        );

        assert.equal(options.form.note, "AeD");

        assert.equal(options.maxRetries, 0);

        assert.equal(options.maxRedirects, 0);

        if (networkFailure) {
            throw new Error("Network failure");
        }

        return {

            status: () => responseStatus,

            text: async () => responseHtml,
        };
    };

    // =====================================
    // 4. Mock search result
    // =====================================

    const searchResult = {

        success: true,

        provider: "sawa",

        status: "subscriber_found",

        identityVerified: false,

        subscriber: {

            requestedPhone: "131234567",

            name: "Test Subscriber",

            balance: 0,

            monthlyCost: 185,
        },
    };

    // =====================================
    // 5. Mock MongoDB store
    // =====================================

    const store = {

        reserveConfirmation: async (data) => {

            assert.equal(data.orderId, orderId);

            assert.equal(data.claimId, claimId);

            assert.equal(data.provider, "sawa");

            assert.equal(
                data.subscriberId,
                "131234567"
            );

            assert.equal(data.amount, 1);

            assert.equal(
                data.receiptNumber,
                reference
            );

            assert.equal(
                data.transactionId,
                reference
            );

            reserved = allowed;

            return {

                allowed,

                reason: allowed
                    ? null
                    : "ORDER_ALREADY_EXISTS",
            };
        },

        markProviderAccepted: async (data) => {

            assert.equal(data.orderId, orderId);

            assert.equal(data.claimId, claimId);

            assert.equal(data.provider, "sawa");

            assert.equal(
                data.subscriberId,
                "131234567"
            );

            assert.equal(data.amount, 1);

            assert.equal(
                data.receiptNumber,
                reference
            );

            assert.equal(
                data.transactionId,
                reference
            );

            if (storageFailure) {
                throw new Error("Database failure");
            }

            savedStatus = "provider_accepted";
        },

        markCompleted: async () => {

            savedStatus = "completed";

            throw new Error(
                "SAWA must not be marked completed here"
            );
        },

        markManualRequired: async () => {

            savedStatus = "manual_required";

            throw new Error(
                "Unexpected manual payment transition"
            );
        },

        markVerificationRequired: async () => {

            savedStatus = "verification_required";
        },
    };

    // =====================================
    // 6. Prepare payment
    // =====================================

    const prepared = await prepareHttpPayment({

        session,

        config,

        searchResult,

        phone: "013-1234567",

        amount: 1,
    });

    assert.equal(
        prepared.status,
        "payment_prepared"
    );

    assert.equal(requests, 0);

    // =====================================
    // 7. Submit payment preparation
    // =====================================

    const confirmation = submitHttpPayment({

        session,

        config,

        prepared,

        orderId,
    });

    assert.equal(
        confirmation.status,
        "awaiting_confirmation"
    );

    assert.equal(
        confirmation.receiptNumber,
        reference
    );

    assert.equal(
        confirmation.transactionId,
        reference
    );

    assert.equal(
        confirmation.referenceType,
        "internal"
    );

    assert.equal(requests, 0);

    // =====================================
    // 8. Confirm payment
    // =====================================

    const args = {

        session,

        config,

        store,

        orderId,

        claimId,

        confirmation,

        sendPayment,
    };

    const result = await confirmHttpPayment(args);

    // =====================================
    // 9. Prevent duplicate confirmation
    // =====================================

    const requestsBeforeRetry = requests;

    await assert.rejects(
        () => confirmHttpPayment(args),
        /Invalid SAWA confirmation/
    );

    assert.equal(
        requests,
        requestsBeforeRetry
    );

    return {

        result,

        requests,

        savedStatus,
    };
}

// =========================================
// TEST 1: Successful acceptance
// =========================================

const success = await runTest();

assert.equal(success.result.success, true);

assert.equal(
    success.result.status,
    "payment_accepted"
);

assert.equal(
    success.result.verificationMethod,
    "provider_response"
);

assert.equal(
    success.result.providerAcceptanceOnly,
    true
);

assert.equal(success.requests, 1);

assert.equal(
    success.savedStatus,
    "provider_accepted"
);

console.log("[PASS] Successful guarded payment");

// =========================================
// TEST 2: Duplicate reservation
// =========================================

const blocked = await runTest({
    allowed: false,
});

assert.equal(
    blocked.result.status,
    "blocked"
);

assert.equal(blocked.requests, 0);

assert.equal(blocked.savedStatus, null);

console.log("[PASS] Blocked payment was not sent");

// =========================================
// TEST 3: Invalid provider response
// =========================================

const invalid = await runTest({

    responseHtml: "<html>Unknown response</html>",
});

assert.equal(
    invalid.result.status,
    "verification_required"
);

assert.equal(invalid.requests, 1);

assert.equal(
    invalid.savedStatus,
    "verification_required"
);

console.log("[PASS] Invalid response - no retry");

// =========================================
// TEST 4: Network failure
// =========================================

const failed = await runTest({

    networkFailure: true,
});

assert.equal(
    failed.result.status,
    "verification_required"
);

assert.equal(failed.requests, 1);

assert.equal(
    failed.savedStatus,
    "verification_required"
);

console.log("[PASS] Network failure - no retry");

// =========================================
// TEST 5: Server error
// =========================================

const serverError = await runTest({

    responseStatus: 500,
});

assert.equal(
    serverError.result.status,
    "verification_required"
);

assert.equal(serverError.requests, 1);

console.log("[PASS] Server error - no retry");

// =========================================
// TEST 6: Provider error
// =========================================

const providerError = await runTest({

    responseHtml: `
        <div class="alert alert-danger">
            رصيد غير كاف
        </div>
    `,
});

assert.equal(
    providerError.result.status,
    "verification_required"
);

assert.equal(providerError.requests, 1);

console.log("[PASS] Provider error - no retry");

// =========================================
// TEST 7: Database failure after acceptance
// =========================================

const storageError = await runTest({

    storageFailure: true,
});

assert.equal(
    storageError.result.status,
    "verification_required"
);

assert.equal(
    storageError.result.reason,
    "SAVE_ACCEPTANCE_FAILED"
);

assert.equal(storageError.requests, 1);

assert.equal(
    storageError.savedStatus,
    "verification_required"
);

console.log("[PASS] Database failure - no retry");

console.log("==============================");

console.log(
    "All SAWA payment guard tests passed"
);

console.log("==============================");