import { parseHtml } from "../../utils/html.js";

export async function loginHttp(session, config) {
  const { client } = session;
  const { username, password } = config;

  session.authenticated = false;

  // Validate credentials
  if (!username || !password) {
    throw new Error("Missing INET credentials");
  }

  // Open login page
  const loginPage = await client.get("/");

  if (!loginPage.ok()) {
    throw new Error(
      `Login page error: ${loginPage.status()}`
    );
  }

  // Parse login page HTML
  const loginHtml = await loginPage.text();
  const $login = parseHtml(loginHtml);

  const form = $login('form[name="loginForm"]');

  if (form.length !== 1) {
    throw new Error("INET login form not found");
  }

  // Check expected login form
  if (
    form.attr("action") !== "/" ||
    form.attr("method")?.toLowerCase() !== "post"
  ) {
    throw new Error("Unexpected login form");
  }

  const action = form
    .find('input[name="action"]')
    .val();

  const submitValue = form
    .find('input[type="submit"][name="login"]')
    .val();

  if (action !== "login" || !submitValue) {
    throw new Error("Unexpected login fields");
  }

  // Stop if the form contains additional fields
  const knownFields = [
    "action",
    "username",
    "password",
    "login",
  ];

  const unexpectedFields = form
    .find("input[name], select[name], textarea[name]")
    .toArray()
    .some((element) => {
      return !knownFields.includes(
        $login(element).attr("name")
      );
    });

  if (unexpectedFields) {
    throw new Error(
      "Additional login fields require review"
    );
  }


  // Send login request
  const response = await client.post("/", {
    form: {
      action,
      username,
      password,
      login: submitValue,
    },
  });


  if (!response.ok()) {
    throw new Error(
      `INET login HTTP error: ${response.status()}`
    );
  }

  // Parse response
  const html = await response.text();
  const $ = parseHtml(html);

  const hasLoginForm =
    $('form[name="loginForm"]').length > 0;

  const hasDashboard =
    $("body").text().includes("دفع فواتير");

  if (hasLoginForm || !hasDashboard) {
    throw new Error("INET login could not be verified");
  }

  session.authenticated = true;
  session.lastLoginAt = new Date();


  return {
    success: true,
    provider: "inet",
    mode: "http",
    authenticated: true,
  };
}