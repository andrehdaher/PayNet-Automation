import { parseHtml } from "../../utils/html.js";

import { providers } from "../../config/providers.js";
import { writeFile } from "node:fs/promises";
import { normalizePhone } from "../../utils/phoneUtils.js";
import {
  formatProviderPhone,
} from "../../utils/phoneUtils.js";

import {
  handleSearchResults,
} from "../../utils/searchDecision.js";

const BILLING_PATH =
  "/?pg=posservices&papp=posaccountsbilling";

// Load and validate billing form
const loadBillingForm = async (session) => {
  if (!session.authenticated) {
    throw new Error("INET session is not authenticated");
  }

  const response = await session.client.get(BILLING_PATH);

  if (!response.ok()) {
    throw new Error(
      `Billing HTTP error: ${response.status()}`
    );
  }

  const $ = parseHtml(await response.text());

  if ($('form[name="loginForm"]').length > 0) {
    session.authenticated = false;

    throw new Error("INET session expired");
  }

  const form = $("#appForm");

  if (
    form.length !== 1 ||
    form.find("#search_subscription_phone").length !== 1
  ) {
    throw new Error("INET billing form not found");
  }


  return { $, form };
};

// Open billing page
export const openHttpBillingPage = async (session) => {
  await loadBillingForm(session);

  return {
    success: true,
    status: "billing_page_opened",
    authenticated: true,
  };
};

// Search subscriber
export const searchHttp = async (session, phone) => {
  const formattedPhone = normalizePhone(phone);


  const { form } = await loadBillingForm(session);

  // Validate search form
  if (
    form.attr("method")?.toLowerCase() !== "post" ||
    form.attr("action") !== BILLING_PATH ||
    form.find('input[name="pa"]').val() !== "list"
  ) {
    throw new Error("Unexpected search form");
  }

  const operator = form.find(
    'select[name="subscription_phone_pat"]'
  );

  if (
    operator.find('option[value="like"]').length !== 1
  ) {
    throw new Error("LIKE operator is unavailable");
  }

  // Read search form fields
  const fields = form.serializeArray();

  const body = new URLSearchParams();

  for (const field of fields) {
    body.append(field.name, field.value);
  }

  // Set search values
  body.set("subscription_phone", formattedPhone);
  body.set("subscription_phone_pat", "like");

  // Get search button value
  const submit = form.find(
    '#submitDiv input[type="submit"][name="submit_1_152"]'
  );

  if (submit.length !== 1 || !submit.val()) {
    throw new Error("Search submit button not found");
  }

  body.set("submit_1_152", submit.val());

  // Send search request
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
      `Search HTTP error: ${response.status()}`
    );
  }

const html = await response.text();

// Save HTML response for debugging
await writeFile(
  "inet-search-response.html",
  html,
  "utf8"
);


  const $ = parseHtml(html);

  if ($('form[name="loginForm"]').length > 0) {
    session.authenticated = false;

    throw new Error("INET session expired");
  }

  // Parse search results
return parseSearchResults(
  $,
  formattedPhone,
  response.url()
);

};

const parseSearchResults = ($, expectedPhone, responseUrl) => {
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

  const result = handleSearchResults(
    subscribers,
    totalCount
  );

  if (!result.success) {
    return result;
  }

  // Verify subscriber phone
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

  // Find add payment link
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

  // Validate payment URL
  const paymentUrl = new URL(
    href,
    responseUrl
  );

  if (
    paymentUrl.protocol !== "https:" ||
    paymentUrl.origin !== new URL(responseUrl).origin
  ) {
    throw new Error("Unexpected payment URL");
  }

  // Extract subscriber ID
  const subscriberId =
    paymentUrl.searchParams.get("sub_id");

  if (!subscriberId || !/^\d+$/.test(subscriberId)) {
    throw new Error("Invalid subscriber ID");
  }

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
