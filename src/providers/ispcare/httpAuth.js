import { parseHtml } from "../../utils/html.js";

export async function loginHttp(session, config) {

  const { client } = session;

  const {
    id,
    name,
    url,
    username,
    password,
  } = config;

  // =====================================
  // 1. Validate provider session
  // =====================================

  if (
    session.provider !== id ||
    session.url !== url
  ) {
    throw new Error("Provider session mismatch");
  }

  session.authenticated = false;

  // Validate credentials

  if (!username || !password) {
    throw new Error(`Missing ${name} credentials`);
  }

  console.log(`[${name}] Starting HTTP login`);

  // =====================================
  // 2. Open login page
  // =====================================

  const loginPage = await client.get("/");

  if (!loginPage.ok()) {
    throw new Error(
      `${name} login page error: ${loginPage.status()}`
    );
  }

  // =====================================
  // 3. Parse login page
  // =====================================

  const loginHtml = await loginPage.text();

  const $login = parseHtml(loginHtml);

  const form = $login('form[name="loginForm"]');

  if (form.length !== 1) {
    throw new Error(`${name} login form not found`);
  }

  // Check expected login form

  if (
    form.attr("action") !== "/" ||
    form.attr("method")?.toLowerCase() !== "post"
  ) {
    throw new Error(`${name} unexpected login form`);
  }

  const action = form
    .find('input[name="action"]')
    .val();

  const submitValue = form
    .find('input[type="submit"][name="login"]')
    .val();

  if (action !== "login" || !submitValue) {
    throw new Error(`${name} unexpected login fields`);
  }

  // =====================================
  // 4. Validate login form fields
  // =====================================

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
      `${name} additional login fields require review`
    );
  }

  // =====================================
  // 5. Send login request
  // =====================================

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
      `${name} login HTTP error: ${response.status()}`
    );
  }

  // =====================================
  // 6. Verify authentication
  // =====================================

  const html = await response.text();

  const $ = parseHtml(html);

  const hasLoginForm =
    $('form[name="loginForm"]').length > 0;

  const hasDashboard =
    $("body").text().includes("دفع فواتير");

  if (hasLoginForm || !hasDashboard) {
    throw new Error(
      `${name} login could not be verified`
    );
  }

  // =====================================
  // 7. Update provider session
  // =====================================

  session.authenticated = true;

  session.lastLoginAt = new Date();

  console.log(`[${name}] HTTP login successful`);

  return {
    success: true,
    provider: id,
    mode: "http",
    authenticated: true,
  };
}