import { parseHtml } from "../../utils/html.js";

import { providers } from "../../config/providers.js";

import { normalizePhone } from "../../utils/phoneUtils.js";

import {
  handleSearchResults,
} from "../../utils/searchDecision.js";

const BILLING_PATH =
  "/?pg=posservices&papp=posaccountsbilling";

// ==========================================
// 1. Get provider configuration
// ==========================================

const getSessionConfig = (session) => {

  const providerId = session?.provider;

  if (
    !providerId ||
    !Object.hasOwn(providers, providerId)
  ) {
    throw new Error("Invalid session provider");
  }

  const config = providers[providerId];

  if (!config.enabled) {
    throw new Error("Provider is disabled");
  }

  if (session.url !== config.url) {
    throw new Error("Provider session URL mismatch");
  }

  return config;
};

// ==========================================
// 2. Load and validate billing form
// ==========================================

const loadBillingForm = async (session) => {

  const config = getSessionConfig(session);

  if (!session.authenticated) {
    throw new Error(
      `${config.name} session is not authenticated`
    );
  }

  const response = await session.client.get(
    BILLING_PATH
  );

  if (!response.ok()) {
    throw new Error(
      `${config.name} billing HTTP error: ${response.status()}`
    );
  }

  const $ = parseHtml(await response.text());

  // Check session expiration

  if ($('form[name="loginForm"]').length > 0) {

    session.authenticated = false;

    throw new Error(
      `${config.name} session expired`
    );
  }

  const form = $("#appForm");

  if (
    form.length !== 1 ||
    form.find("#search_subscription_phone").length !== 1
  ) {
    throw new Error(
      `${config.name} billing form not found`
    );
  }

  return {
    $,
    form,
    config,
  };
};

// ==========================================
// 3. Open billing page
// ==========================================

export const openHttpBillingPage = async (session) => {

  const { config } = await loadBillingForm(session);

  return {
    success: true,
    provider: config.id,
    status: "billing_page_opened",
    authenticated: true,
  };
};

// ==========================================
// 4. Search subscriber
// ==========================================

export const searchHttp = async (session, phone) => {

  // Normalize phone number

  const formattedPhone = normalizePhone(phone);

  const { form, config } = await loadBillingForm(
    session
  );

  console.log(`[${config.name}] Searching subscriber`);

  // ========================================
  // Validate search form
  // ========================================

  if (
    form.attr("method")?.toLowerCase() !== "post" ||
    form.attr("action") !== BILLING_PATH ||
    form.find('input[name="pa"]').val() !== "list"
  ) {
    throw new Error(
      `${config.name} unexpected search form`
    );
  }

  // ========================================
  // Validate search operator
  // ========================================

  const searchOperator = config.searchOperator || "like";

  if (searchOperator !== "like") {
    throw new Error("Unsupported search operator");
  }

  const operator = form.find(
    'select[name="subscription_phone_pat"]'
  );

  if (
    operator.length !== 1 ||
    operator.find(
      `option[value="${searchOperator}"]`
    ).length !== 1
  ) {
    throw new Error(
      `${config.name} search operator is unavailable`
    );
  }

  // ========================================
  // Read search form fields
  // ========================================

  const fields = form.serializeArray();

  const body = new URLSearchParams();

  for (const field of fields) {
    body.append(field.name, field.value);
  }

  // Set search values

  body.set(
    "subscription_phone",
    formattedPhone
  );

  body.set(
    "subscription_phone_pat",
    searchOperator
  );

  // ========================================
  // Get search button
  // ========================================

  const submit = form.find(
    '#submitDiv input[type="submit"][name="submit_1_152"]'
  );

  if (submit.length !== 1 || !submit.val()) {
    throw new Error(
      `${config.name} search submit button not found`
    );
  }

  body.set("submit_1_152", submit.val());

  // ========================================
  // Send search request
  // ========================================

  const response = await session.client.post(
    BILLING_PATH,
    {
      data: body.toString(),

      headers: {
        "Content-Type":
          "application/x-www-form-urlencoded",
      },
    }
  );

  if (!response.ok()) {
    throw new Error(
      `${config.name} search HTTP error: ${response.status()}`
    );
  }

  const html = await response.text();

  const $ = parseHtml(html);

  // ========================================
  // Check session expiration
  // ========================================

  if ($('form[name="loginForm"]').length > 0) {

    session.authenticated = false;

    throw new Error(
      `${config.name} session expired`
    );
  }

  // ========================================
  // Parse search results
  // ========================================
  // ==========================================
  // Inspect search result structure
  // ==========================================

  console.log("========== SEARCH DEBUG ==========");

  console.log("Provider:", config.id);

  console.log(
    "Visible rows:",
    $("table.ispcare-list-data tr.ispcare-list-row").length
  );

  const paginationElements = $("[id], [class]")
    .filter((index, element) => {

      const id = $(element).attr("id") || "";

      const className = $(element).attr("class") || "";

      return /pagination|pager|paging|total|count|summary/i.test(
        `${id} ${className}`
      );
    });

  console.log(
    "Pagination elements:",
    paginationElements.length
  );

  paginationElements.each((index, element) => {

    console.log({
      tag: element.tagName,
      id: $(element).attr("id"),
      class: $(element).attr("class"),
      text: $(element).text().trim().slice(0, 150),
    });

  });

  console.log("========== END DEBUG ==========");

  // ==========================================
  // Parse search results
  // ==========================================

  const result = parseSearchResults(
    $,
    formattedPhone,
    response.url()
  );

  console.log(`[${config.name}] Search result:`, {
    success: result.success,
    status: result.status,
    reason: result.reason || null,
  });

  return {
    ...result,
    provider: config.id,
  };
};

// ==========================================
// 5. Parse search results
// ==========================================

const parseSearchResults = (
  $,
  expectedPhone,
  responseUrl
) => {

  const table = $("table.ispcare-list-data");

  if (table.length !== 1) {
    return {
      success: false,
      status: "manual_required",
      reason: "RESULTS_TABLE_NOT_FOUND",
    };
  }

  const subscribers = [];

  table.find("tr.ispcare-list-row").each((index, row) => {

    const getField = (label) => {

      return $(row)
        .find(`td[data-label="${label}"]`)
        .text()
        .trim();
    };

    subscribers.push({
      name: getField("الاسم الكامل"),

      phone: getField("رقم الهاتف"),

      serviceGroup: getField("مجموعة الخدمات"),

      monthlyCost: getField("الكلفة الشهرية"),

      financialStatus: getField("الحالة المالية"),

      balance: getField("الرصيد"),
    });
  });

  const totalCount = subscribers.length;

  console.log("Subscribers found:", totalCount);

  const result = handleSearchResults(
    subscribers,
    totalCount
  );
    // ========================================
  // Stop when search is not successful
  // ========================================

  if (!result.success) {
    return result;
  }

  // ========================================
  // Verify subscriber phone
  // ========================================

  let actualPhone;

  try {

    actualPhone = normalizePhone(
      result.subscriber.phone
    );

  } catch {

    return {
      success: false,
      status: "manual_required",
      reason: "INVALID_SUBSCRIBER_PHONE",
    };
  }

  if (actualPhone !== expectedPhone) {
    return {
      success: false,
      status: "manual_required",
      reason: "SUBSCRIBER_PHONE_MISMATCH",
    };
  }

  // ========================================
  // Find add payment link
  // ========================================

  const row = table.find(
    "tr.ispcare-list-row"
  ).first();

  const link = row.find(
    'a[title="أضف دفعة"]'
  );

  const href = link.attr("href");

  if (link.length !== 1 || !href) {
    throw new Error("Payment link not found");
  }

  // ========================================
  // Validate payment URL
  // ========================================

  const paymentUrl = new URL(
    href,
    responseUrl
  );

  if (
    paymentUrl.protocol !== "https:" ||
    paymentUrl.origin !== new URL(responseUrl).origin ||
    paymentUrl.username ||
    paymentUrl.password
  ) {
    throw new Error("Unexpected payment URL");
  }

  // ========================================
  // Extract subscriber ID
  // ========================================

  const subscriberIds =
    paymentUrl.searchParams.getAll("sub_id");

  if (
    subscriberIds.length !== 1 ||
    !/^\d+$/.test(subscriberIds[0])
  ) {
    throw new Error("Invalid subscriber ID");
  }

  const subscriberId = subscriberIds[0];

  // ========================================
  // Return verified subscriber
  // ========================================

  return {
    ...result,

    subscriber: {
      ...result.subscriber,

      subscriberId,

      paymentPath:
        paymentUrl.pathname + paymentUrl.search,
    },
  };
};