const LOGIN_PATH = "/pos-api/api/auth/login";

const VIEW_ORIGIN = "https://www.pos.view.sy";

export async function loginHttp(session, config) {

    if (
        !config ||
        config.id !== "view" ||
        session?.provider !== config.id ||
        session?.url !== config.url ||
        !session?.client
    ) {
        throw new Error("Invalid VIEW session");
    }

    if (new URL(config.url).origin !== VIEW_ORIGIN) {
        throw new Error("Invalid VIEW URL");
    }

    if (!config.username || !config.password) {
        throw new Error("Missing VIEW credentials");
    }

    // Clear old authentication state

    session.authenticated = false;
    session.token = null;
    session.refreshToken = null;

    console.log("[View] Starting HTTP login");

    // Send login request

    const response = await session.client.post(LOGIN_PATH, {
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
        },

        data: {
            username: config.username,
            password: config.password,
        },

        maxRedirects: 0,
        maxRetries: 0,
        ignoreHTTPSErrors: false,
    });

    console.log(
        "[View] Login HTTP status:",
        response.status()
    );

    // Validate HTTP response

    if (response.status() !== 201) {
        throw new Error(
            `VIEW login failed: HTTP ${response.status()}`
        );
    }

    // Read JSON response

    const result = await response.json();

    // Validate authentication result

    if (
        result?.status !== "ok" ||
        typeof result.token !== "string" ||
        !result.token.trim() ||
        typeof result.refresh !== "string" ||
        !result.refresh.trim()
    ) {
        throw new Error("Invalid VIEW login response");
    }

    // Save authentication in memory

    session.token = result.token;
    session.refreshToken = result.refresh;
    session.authenticated = true;
    session.lastLoginAt = new Date();

    console.log("[View] HTTP login successful");

    return {
        success: true,
        provider: config.id,
        mode: "http",
        authenticated: true,
        lastLoginAt: session.lastLoginAt,
    };
}