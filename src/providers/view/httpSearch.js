const SEARCH_PATH = "/pos-api/api/subdsl";

const VIEW_ORIGIN = "https://www.pos.view.sy";

// Format phone number for VIEW
export function formatViewPhone(phone, prefix = "013") {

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
        const error = new Error("Invalid VIEW phone format");
        error.code = "INVALID_PHONE_FORMAT";
        throw error;
    }

    // Add VIEW phone prefix
    return `013-${value}`;
}
// Search subscriber
export async function searchHttp(session, phone, config) {

    if (
        config?.id !== "view" ||
        session?.provider !== config.id ||
        session?.url !== config.url ||
        !session.authenticated ||
        !session.token ||
        !session.client
    ) {
        throw new Error("Invalid VIEW authenticated session");
    }

    if (new URL(config.url).origin !== VIEW_ORIGIN) {
        throw new Error("Invalid VIEW URL");
    }

    const formattedPhone = formatViewPhone(
        phone,
        config.phonePrefix
    );

    console.log("[View] Starting HTTP search");

    // Send search request
    const response = await session.client.get(
        `${VIEW_ORIGIN}${SEARCH_PATH}/${encodeURIComponent(formattedPhone)}`,
        {
            headers: {
                Authorization: `Bearer ${session.token}`,
                Accept: "application/json",
            },

            maxRedirects: 0,
            maxRetries: 0,
            ignoreHTTPSErrors: false,
        }
    );

    console.log(
        "[View] Search HTTP status:",
        response.status()
    );

    // Invalid or expired token
    if (response.status() === 401) {

        session.authenticated = false;
        session.token = null;

        const error = new Error("VIEW token rejected");

        error.code = "VIEW_AUTH_REQUIRED";

        throw error;
    }

    if (response.status() !== 200) {
        throw new Error("VIEW search request failed");
    }

    const subscribers = await response.json();

    // Validate response
    if (!Array.isArray(subscribers)) {

        return {
            success: false,
            provider: "view",
            status: "manual_required",
            reason: "INVALID_SEARCH_RESPONSE",
        };
    }

    const count = subscribers.length;

    console.log("[View] Search result count:", count);

    // No subscriber found
    if (count === 0) {

        return {
            success: false,
            provider: "view",
            status: "manual_required",
            reason: "SUBSCRIBER_NOT_FOUND",
            count,
        };
    }

    // Multiple subscribers
    if (count !== 1) {

        return {
            success: false,
            provider: "view",
            status: "manual_required",
            reason: "MULTIPLE_SUBSCRIBERS",
            count,
        };
    }

    const subscriber = subscribers[0];

    if (
        !subscriber ||
        typeof subscriber.USERNAME !== "string" ||
        !subscriber.USERNAME.trim() ||
        typeof subscriber.TELEPHONE !== "string"
    ) {
        return {
            success: false,
            provider: "view",
            status: "manual_required",
            reason: "INVALID_SUBSCRIBER_DATA",
            count,
        };
    }

    // Verify exact phone match
    if (subscriber.TELEPHONE.trim() !== formattedPhone) {

        return {
            success: false,
            provider: "view",
            status: "manual_required",
            reason: "PHONE_MISMATCH",
            count,
        };
    }

    console.log("[View] Subscriber verified");

return {
    success: true,
    provider: "view",
    status: "subscriber_found",
    count,

    subscriber: {
        subscriberId: subscriber.CUSTOMERID,
        username: subscriber.USERNAME,
        phone: subscriber.TELEPHONE,
        name: subscriber.FULLNAME,
        status: subscriber.STATUS,
        monthlyCost: subscriber.COST,
        balance: subscriber.BALANCE,
        expiryDate: subscriber.EXPIRYDATE,
        originalSpeed: subscriber.ORGINAL_SPEED,
        currentSpeed: subscriber.CURRENT_SPEED,
    },

    responseFields: Object.keys(subscriber),
};
}