import * as cheerio from "cheerio";

const SAWA_ORIGIN = "http://sp.sawaisp.sy";

const LOGIN_PATH = "/abili/login";
const CHARGE_PATH = "/charge_balance_to_customer";
const HOME_PATH = "/abili/home";

export async function loginHttp(session, config) {

    // =====================================
    // 1. Validate configuration
    // =====================================

    if (
        config?.id !== "sawa" ||
        session?.provider !== "sawa" ||
        session?.url !== config.url ||
        !session?.client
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

    if (config.allowInsecureHttp !== true) {
        throw new Error("Insecure SAWA HTTP is disabled");
    }

    if (!config.username || !config.password) {
        throw new Error("Missing SAWA credentials");
    }

    session.authenticated = false;

    console.log("[Sawa] Starting HTTP login");

    // =====================================
    // 2. Open login page
    // =====================================

    const loginPage = await session.client.get(
        LOGIN_PATH,
        {
            maxRedirects: 0,
            maxRetries: 0,
        }
    );

    console.log(
        "[Sawa] Login page status:",
        loginPage.status()
    );

    if (loginPage.status() !== 200) {
        throw new Error("SAWA login page unavailable");
    }

    const html = await loginPage.text();

    const $ = cheerio.load(html);

    // =====================================
    // 3. Find login form
    // =====================================

    const loginForm = $("form").filter((_, element) => {

        const form = $(element);

        return (
            form.find('input[name="username"]').length === 1 &&
            form.find('input[name="password"]').length === 1
        );
    });

    if (loginForm.length !== 1) {
        throw new Error("SAWA login form not verified");
    }

    const action = new URL(
        loginForm.attr("action") || LOGIN_PATH,
        SAWA_ORIGIN
    );

    if (
        action.href !== `${SAWA_ORIGIN}${LOGIN_PATH}` ||
        loginForm.attr("method")?.toLowerCase() !== "post"
    ) {
        throw new Error("Invalid SAWA login destination");
    }

    // =====================================
    // 4. Extract CSRF token
    // =====================================

    const tokenField = loginForm.find(
        'input[name="_token"]'
    );

    const statusField = loginForm.find(
        'input[name="status"]'
    );

    const csrfToken = tokenField.val();

    const status = statusField.val();

    if (
        tokenField.length !== 1 ||
        typeof csrfToken !== "string" ||
        !csrfToken.trim()
    ) {
        throw new Error("SAWA CSRF token not found");
    }

    if (
        statusField.length !== 1 ||
        status !== "ENABLED"
    ) {
        throw new Error("Invalid SAWA login form status");
    }

    console.log("[Sawa] CSRF token extracted");

    // =====================================
    // 5. Submit login form
    // =====================================

    const response = await session.client.post(
        LOGIN_PATH,
        {
            headers: {
                Accept: "text/html,application/xhtml+xml",

                Origin: SAWA_ORIGIN,

                Referer: `${SAWA_ORIGIN}${LOGIN_PATH}`,
            },

            form: {
                _token: csrfToken,

                status: "ENABLED",

                username: config.username,

                password: config.password,
            },

            maxRedirects: 0,

            maxRetries: 0,
        }
    );

    console.log(
        "[Sawa] Login response status:",
        response.status()
    );

    if (response.status() !== 302) {
        throw new Error("SAWA login failed");
    }
// =====================================
// 6. Validate redirect
// =====================================

const location = response.headers()["location"];

if (!location) {
    throw new Error("SAWA redirect missing");
}

const redirectURL = new URL(
    location,
    `${SAWA_ORIGIN}${LOGIN_PATH}`
);

console.log("[Sawa] Redirect details:", {
    origin: redirectURL.origin,
    pathname: redirectURL.pathname,
    hasQuery: Boolean(redirectURL.search),
});

// Allowed redirect paths

const allowedPaths = [
    "/",
    "/abili",
    "/abili/",
    "/abili/home",
    "/abili/home/",
];

if (
    redirectURL.origin !== SAWA_ORIGIN ||
    redirectURL.username ||
    redirectURL.password ||
    redirectURL.search ||
    redirectURL.hash ||
    !allowedPaths.includes(redirectURL.pathname)
) {
    throw new Error("SAWA login redirect not verified");
}

console.log("[Sawa] Login redirect verified");

// =====================================
// 7. Verify authenticated session
// =====================================

const homeResponse = await session.client.get(
    HOME_PATH,
    {
        maxRedirects: 0,
        maxRetries: 0,
    }
);

console.log(
    "[Sawa] Home page status:",
    homeResponse.status()
);

if (homeResponse.status() !== 200) {
    throw new Error("SAWA home page unavailable");
}

// Open charge balance page

const chargeResponse = await session.client.get(
    CHARGE_PATH,
    {
        maxRedirects: 0,
        maxRetries: 0,
    }
);

console.log(
    "[Sawa] Charge page status:",
    chargeResponse.status()
);

if (chargeResponse.status() !== 200) {
    throw new Error("SAWA charge page unavailable");
}

// Parse charge page HTML

const chargeHtml = await chargeResponse.text();

const charge = cheerio.load(chargeHtml);

const pageText = charge("body")
    .text()
    .replace(/\s+/g, " ")
    .trim();

// Check that login form is not present

const hasLoginForm =
    charge('input[name="username"]').length > 0 &&
    charge('input[name="password"]').length > 0;

// Check charge page content

const hasPhoneField =
    charge('input[placeholder*="رقم الهاتف"]').length > 0;

const hasAmountField =
    charge('input[placeholder*="الرصيد المراد شحنه"]').length > 0;

const hasChargePage =
    pageText.includes("شحن رصيد") &&
    charge("form").length > 0;

console.log("[Sawa] Authentication check:", {
    hasLoginForm,
    hasPhoneField,
    hasAmountField,
    hasChargePage,
});

if (
    hasLoginForm ||
    !hasPhoneField ||
    !hasAmountField ||
    !hasChargePage
) {
    throw new Error("SAWA authentication not verified");
}

console.log("[Sawa] Charge page verified");

// =====================================
    // 8. Save session state
    // =====================================

    session.authenticated = true;

    session.lastLoginAt = new Date();

    console.log("[Sawa] HTTP login successful");

    return {
        success: true,

        provider: "sawa",

        mode: "http",

        authenticated: true,

        lastLoginAt: session.lastLoginAt,
    };
}