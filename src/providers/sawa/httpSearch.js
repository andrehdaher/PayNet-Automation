const SAWA_ORIGIN = "http://sp.sawaisp.sy";

const SEARCH_PATH = "/adslclients/getAdslMemberInfoAjax";

const CHARGE_PATH = "/charge_balance_to_customer";

// =========================================
// 1. Format phone number
// =========================================

export function formatSawaPhone(phone) {

    let value = String(phone ?? "")
        .trim()
        .replace(/[\s-]/g, "");

    // Remove 013 prefix
    if (/^013\d{7}$/.test(value)) {
        value = value.slice(3);
    }

    // Remove 13 prefix
    else if (/^13\d{7}$/.test(value)) {
        value = value.slice(2);
    }

    // Validate local phone number
    if (!/^\d{7}$/.test(value)) {

        const error = new Error(
            "Invalid SAWA phone format"
        );

        error.code = "INVALID_PHONE_FORMAT";

        throw error;
    }

    // SAWA requires 13 without zero
    return `13${value}`;
}

// =========================================
// 2. Search subscriber
// =========================================

export async function searchHttp(
    session,
    phone,
    config
) {

    // Validate session

    if (
        config?.id !== "sawa" ||
        config.allowInsecureHttp !== true ||
        session?.provider !== "sawa" ||
        session?.url !== config.url ||
        session.authenticated !== true ||
        !session.client
    ) {
        throw new Error(
            "Invalid SAWA authenticated session"
        );
    }

    const url = new URL(config.url);

    if (
        url.origin !== SAWA_ORIGIN ||
        url.username ||
        url.password
    ) {
        throw new Error("Invalid SAWA URL");
    }

    // Format phone

    const formattedPhone = formatSawaPhone(phone);

    console.log("[Sawa] Starting HTTP search");

    // Build search request

    const searchUrl =
        `${SEARCH_PATH}/${formattedPhone}?_=${Date.now()}`;

    // Send search request

    const response = await session.client.get(
        searchUrl,
        {
            headers: {

                Accept:
                    "application/json, text/javascript, */*; q=0.01",

                "X-Requested-With":
                    "XMLHttpRequest",

                Referer:
                    `${SAWA_ORIGIN}${CHARGE_PATH}`,
            },

            maxRedirects: 0,

            maxRetries: 0,
        }
    );

    console.log(
        "[Sawa] Search HTTP status:",
        response.status()
    );

    // Handle expired session

    if (
        response.status() === 302 ||
        response.status() === 401 ||
        response.status() === 403
    ) {

        session.authenticated = false;

        throw new Error(
            "SAWA session expired or rejected"
        );
    }

    if (response.status() !== 200) {
        throw new Error(
            "SAWA search request failed"
        );
    }

    // Parse JSON response

    let result;

    try {

        result = await response.json();

    } catch {

        return {
            success: false,
            provider: "sawa",
            status: "manual_required",
            reason: "INVALID_SEARCH_RESPONSE",
        };
    }

    // Validate response structure

    if (
        !result ||
        typeof result !== "object" ||
        Array.isArray(result)
    ) {
        return {
            success: false,
            provider: "sawa",
            status: "manual_required",
            reason: "INVALID_SEARCH_RESPONSE",
        };
    }

    // Validate subscriber information

    if (
        typeof result.full_name !== "string" ||
        !result.full_name.trim() ||
        typeof result.balance !== "number" ||
        !Number.isFinite(result.balance) ||
        result.pkg_price == null ||
        String(result.pkg_price).trim() === "" ||
        !Number.isFinite(Number(result.pkg_price))
    ) {

        return {
            success: false,
            provider: "sawa",
            status: "manual_required",
            reason: "SUBSCRIBER_NOT_VERIFIED",
        };
    }

    console.log("[Sawa] Subscriber found");

    return {

        success: true,

        provider: "sawa",

        status: "subscriber_found",

        identityVerified: false,

        subscriber: {

            requestedPhone: formattedPhone,

            name: result.full_name,

            balance: result.balance,

            monthlyCost: result.pkg_price,

            billDate: result.bill ?? null,

            lastCharge: result.last_charge ?? null,

            staticIp: result.static_ip ?? null,

            iptv: result.iptv ?? null,

            iptvSession: result.iptv_session ?? null,
        },

        responseFields: Object.keys(result),
    };
}