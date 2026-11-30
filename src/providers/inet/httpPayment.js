import { parseHtml } from "../../utils/html.js";
import {
  normalizePhone,
} from "../../utils/phoneUtils.js";
import { writeFileSync } from "node:fs";


import {
  readReceiptField,
} from "../../utils/receiptUtils.js";

import {
  confirmWithGuard,
} from "../../services/paymentGuard.js";


const confirmationRequests = new WeakMap();

export const openHttpPaymentPage = async (
  session,
  subscriber
) => {
  // Validate session
  if (!session.authenticated) {
    throw new Error("INET session is not authenticated");
  }

  // Validate subscriber
  if (
    !subscriber?.subscriberId ||
    !subscriber?.paymentPath
  ) {
    throw new Error("Missing subscriber payment information");
  }

  // Open payment form
  const response = await session.client.get(
    subscriber.paymentPath
  );



  if (!response.ok()) {
    throw new Error(
      `Payment page HTTP error: ${response.status()}`
    );
  }

  const html = await response.text();

  const $ = parseHtml(html);

  // Check session
  if ($('form[name="loginForm"]').length > 0) {
    session.authenticated = false;

    throw new Error("INET session expired");
  }

  // Find payment form
  const form = $("#appForm");

  const amountInput = form.find(
    'input[name="amount"]'
  );

  const receiptInput = form.find(
    'input[name="transid"]'
  );

  if (
    form.length !== 1 ||
    amountInput.length !== 1 ||
    receiptInput.length !== 1
  ) {
    throw new Error("INET payment form not found");
  }

  // Inspect payment form fields
  const fields = form
    .find("input[name], select[name], textarea[name]")
    .map((index, element) => ({
      name: $(element).attr("name"),
      type: $(element).attr("type") || element.tagName,
    }))
    .get();





// Verify subscriber ID
const subscriberId = form
  .find('input[name="sub_id"]')
  .val();

if (subscriberId !== subscriber.subscriberId) {
  throw new Error("Payment subscriber ID mismatch");
}

// Get payment form destination
const actionUrl = new URL(
  form.attr("action") || response.url(),
  response.url()
);

if (
  actionUrl.protocol !== "https:" ||
  actionUrl.origin !== new URL(response.url()).origin
) {
  throw new Error("Unexpected payment form URL");
}

if (form.attr("method")?.toLowerCase() !== "post") {
  throw new Error("Unexpected payment form method");
}

// Get submit button
const submit = form.find(
  'input[type="submit"][name="submit_1_152"]'
);

if (submit.length !== 1 || !submit.val()) {
  throw new Error("Payment submit button not found");
}


return {
  success: true,
  status: "payment_page_opened",
  subscriberId,
  fields,

  formPath: actionUrl.pathname + actionUrl.search,

  formFields: form.serializeArray(),

  submitValue: submit.val(),
};

};

// Temporary functions
export const prepareHttpPayment = async (
  session,
  subscriber,
  amount,
  notes = 'AeD'
) => {
  // Validate amount
  const paymentAmount = Number(amount);

  if (
    !Number.isSafeInteger(paymentAmount) ||
    paymentAmount <= 0
  ) {
    throw new Error("Invalid payment amount");
  }

  // Load payment page
  const paymentPage = await openHttpPaymentPage(
    session,
    subscriber
  );

  // Prepare request body
  const body = new URLSearchParams();

  for (const field of paymentPage.formFields) {
    body.append(field.name, field.value);
  }

  // Validate required fields
  const requiredFields = [
    "sub_id",
    "faccount_no",
    "code",
    "pa",
    "dfaccount_no",
    "amount",
    "transid",
    "notes",
  ];

  for (const field of requiredFields) {
    if (body.getAll(field).length !== 1) {
      throw new Error(`Invalid payment field: ${field}`);
    }
  }

  // Verify subscriber
  if (body.get("sub_id") !== subscriber.subscriberId) {
    throw new Error("Subscriber ID mismatch");
  }

  // Set payment amount
  body.set("amount", String(paymentAmount));
  body.set("notes", String(notes));

  // Set submit button
  body.set("submit_1_152", paymentPage.submitValue);

  // Prevent using final confirmation form
  const action = body.get("pa");

if (action !== "add_payment") {
  throw new Error("Unexpected payment action");
}

  return {
    success: true,
    status: "payment_prepared",
    subscriberId: subscriber.subscriberId,
    amount: paymentAmount,

    request: {
      path: paymentPage.formPath,
      method: "POST",
      body,
    },
  };
};

export const confirmHttpPayment = async ({
  session,
  store,
  orderId,
  subscriber,
  confirmation,
}) => {
  if (!session.authenticated) {
    throw new Error("INET session is not authenticated");
  }

  if (
    confirmation?.success !== true ||
    confirmation.status !== "awaiting_confirmation"
  ) {
    throw new Error("Invalid confirmation");
  }

  if (
    confirmation.subscriberId !==
    subscriber.subscriberId
  ) {
    throw new Error("Subscriber ID mismatch");
  }

  if (
    confirmation.fee !== 0 ||
    confirmation.total !== confirmation.amount
  ) {
    throw new Error("Invalid payment totals");
  }

  if (
    confirmation.receiptNumber !==
    confirmation.transactionId
  ) {
    throw new Error("Unverified transaction reference");
  }

  const phone = normalizePhone(subscriber.phone);

  const stored = confirmationRequests.get(
    confirmation
  );

  if (!stored || stored.session !== session) {
    throw new Error("Confirmation request unavailable");
  }

  const { request } = stored;

  if (
    request.method !== "POST" ||
    request.body.get("pa") !== "add_do_payment" ||
    request.body.get("sub_id") !== confirmation.subscriberId ||
    request.body.get("amount") !== String(confirmation.amount) ||
    request.body.get("number") !== confirmation.receiptNumber ||
    request.body.get("transid") !== confirmation.transactionId
  ) {
    throw new Error("Final confirmation data mismatch");
  }

  // Payment protection
  return confirmWithGuard({
    store,
    orderId,
    provider: "inet",
    confirmation,
    phone,
    sendAndVerify: async () => {
      // Prevent reuse of the prepared request
      confirmationRequests.delete(confirmation);


      const response = await session.client.post(
        request.path,
        {
          data: request.body.toString(),

          headers: {
            "Content-Type":
              "application/x-www-form-urlencoded",
          },

          maxRetries: 0,
          maxRedirects: 0,
        }
      );



      if (!response.ok()) {
        throw new Error(
          `Final payment HTTP error: ${response.status()}`
        );
      }

const html = await response.text();

const $ = parseHtml(html);

      if ($('form[name="loginForm"]').length > 0) {
        session.authenticated = false;

        throw new Error(
          "Session expired during confirmation"
        );
      }

try {
  const result = verifyHttpPayment($, {
    ...confirmation,
    phone,
  });


  return result;

} catch (error) {
  try {
    writeFileSync(
      "data/inet-final-response.html",
      html,
      {
        encoding: "utf8",
        mode: 0o600,
      }
    );


  } catch (fileError) {
    console.error(
      "[INET] Cannot save diagnostic file:",
      fileError.code
    );
  }

  console.error("[INET] Receipt verification failed:", {
    orderId,
    reason: error.message,
  });

  throw error;
}
    },
  });
};

const readFinancialValue = ($, labels) => {
  const matches = [];

  $("#app-data").find("tr").each((index, row) => {
    const cells = $(row).children("td, th");

    if (cells.length !== 2) {
      return;
    }

    const label = cells
      .eq(0)
      .text()
      .trim()
      .replace(/[:：]\s*$/, "");

    if (labels.includes(label)) {
      matches.push(
        cells.eq(1).text().trim()
      );
    }
  });

  if (matches.length !== 1) {
    throw new Error(
      `Cannot verify financial field: ${labels.join("/")}`
    );
  }

  const value = matches[0]
    .replace(/ل\.س\.?/g, "")
    .trim();

  if (!/^\d+(\.\d+)?$/.test(value)) {
    throw new Error("Invalid financial value");
  }

  const amount = Number(value);

  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Invalid financial amount");
  }

  return amount;
};

export const validateHttpConfirmation = (
  $,
  expected
) => {
  const form = $("#appForm");

  if (form.length !== 1) {
    throw new Error("Confirmation form not found");
  }

  // Read hidden input
  const getField = (name) => {
    const input = form.find(
      `input[type="hidden"][name="${name}"]`
    );

    if (input.length !== 1) {
      throw new Error(
        `Invalid confirmation field: ${name}`
      );
    }

    return String(input.val() ?? "").trim();
  };

  const action = getField("pa");

  const subscriberId = getField("sub_id");

  const amount = Number(getField("amount"));

  const receiptNumber = getField("number");

  const transactionId = getField("transid");

  // Validate confirmation action
  if (action !== "add_do_payment") {
    throw new Error("Unexpected confirmation action");
  }

  // Validate subscriber
  if (subscriberId !== expected.subscriberId) {
    throw new Error("Confirmation subscriber mismatch");
  }

  // Validate amount
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    amount !== expected.amount
  ) {
    throw new Error("Confirmation amount mismatch");
  }

  // Validate receipt
  if (!receiptNumber || !transactionId) {
    throw new Error("Missing receipt information");
  }

  // Validate confirmation button
  const confirmButton = form.find(
    'input[type="submit"][value="تأكيد"]'
  );

  if (confirmButton.length !== 1) {
    throw new Error("Confirmation button not found");
  }


  const totals = validatePaymentTotals(
  $,
  expected.amount
);

return {
  success: true,
  status: "awaiting_confirmation",
  subscriberId,
  amount,
  receiptNumber,
  transactionId,
  fee: totals.fee,
  total: totals.total,
};
};
export const validatePaymentTotals = ($, expectedAmount) => {
  const fee = readFinancialValue($, [
    "الرسوم",
    "رسم الخدمة",
    "رسوم الخدمة",
    "العمولة",
    "رسوم خدمة لنقطة البيع",
  ]);

  const total = readFinancialValue($, [
    "الإجمالي",
    "المجموع",
    "المبلغ الإجمالي",
  ]);

  if (fee !== 0) {
    throw new Error("Unexpected payment fee");
  }

  if (total !== expectedAmount) {
    throw new Error("Payment total mismatch");
  }



  return {
    fee,
    total,
  };
};

export const submitHttpPayment = async (
  session,
  preparedPayment
) => {
  if (!session.authenticated) {
    throw new Error("INET session is not authenticated");
  }

  if (
    !preparedPayment.success ||
    preparedPayment.status !== "payment_prepared"
  ) {
    throw new Error("Payment is not prepared");
  }

  const { request } = preparedPayment;

  if (
    request.method !== "POST" ||
    request.body.get("pa") !== "add_payment"
  ) {
    throw new Error("Invalid preparation request");
  }

  if (
    request.body.get("sub_id") !==
    preparedPayment.subscriberId
  ) {
    throw new Error("Subscriber ID mismatch");
  }

  if (
    request.body.get("amount") !==
    String(preparedPayment.amount)
  ) {
    throw new Error("Payment amount mismatch");
  }


  try {
    const response = await session.client.post(
      request.path,
      {
        data: request.body.toString(),

        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },

        maxRetries: 0,
        maxRedirects: 0,
      }
    );



    if (!response.ok()) {
      throw new Error(
        `Preparation HTTP error: ${response.status()}`
      );
    }

    const html = await response.text();

    const $ = parseHtml(html);

    if ($('form[name="loginForm"]').length > 0) {
      session.authenticated = false;

      throw new Error("INET session expired");
    }

$("#app-data").find("tr").each((index, row) => {
  const cells = $(row).children("td, th");

  if (cells.length === 2) {
    const label = cells.eq(0).text().trim();


  }
});


const confirmation = validateHttpConfirmation(
  $,
  preparedPayment
);

// Prepare final confirmation request
const finalRequest = buildConfirmationRequest(
  $,
  response.url()
);

// Keep request private and bound to this session
confirmationRequests.set(confirmation, {
  session,
  request: finalRequest,
});



return confirmation;

  } catch (error) {
    return {
      success: false,
      status: "manual_required",
      subscriberId: preparedPayment.subscriberId,
      amount: preparedPayment.amount,
      reason: error.message,
    };
  }
};

const buildConfirmationRequest = ($, responseUrl) => {
  const form = $("#appForm");

  if (form.length !== 1) {
    throw new Error("Confirmation form not found");
  }

  const actionUrl = new URL(
    form.attr("action") || responseUrl,
    responseUrl
  );

  if (
    actionUrl.protocol !== "https:" ||
    actionUrl.origin !== new URL(responseUrl).origin
  ) {
    throw new Error("Invalid confirmation URL");
  }

  if (form.attr("method")?.toLowerCase() !== "post") {
    throw new Error("Invalid confirmation method");
  }

  // Find final confirmation button
  const button = form.find(
    'input[type="submit"][value="تأكيد"]'
  );

  if (button.length !== 1 || button.is(":disabled")) {
    throw new Error("Confirmation button not found");
  }

  if (
    button.attr("formaction") !== undefined ||
    button.attr("formmethod") !== undefined ||
    button.attr("formenctype") !== undefined
  ) {
    throw new Error("Unexpected button overrides");
  }

  const body = new URLSearchParams();

  for (const field of form.serializeArray()) {
    body.append(field.name, field.value);
  }

  const buttonName = button.attr("name");

  if (!buttonName || body.has(buttonName)) {
    throw new Error("Invalid confirmation button name");
  }

  body.append(buttonName, button.val());

  const requiredFields = [
    "pa",
    "sub_id",
    "amount",
    "number",
    "transid",
  ];

  for (const name of requiredFields) {
    if (
      body.getAll(name).length !== 1 ||
      !body.get(name)
    ) {
      throw new Error(
        `Invalid confirmation field: ${name}`
      );
    }
  }

  if (body.get("pa") !== "add_do_payment") {
    throw new Error("Invalid final payment action");
  }

  return {
    path: actionUrl.pathname + actionUrl.search,
    method: "POST",
    body,
  };
};

export const verifyHttpPayment = ($, expected) => {
  const successMessage = "تم إضافة الدفعة بنجاح";

  const messages = $("#ispcare-flash")
    .find('.ispcare-flash__item[role="alert"]')
    .map((index, element) =>
      $(element)
        .text()
        .replace(/\s+/g, " ")
        .trim()
    )
    .get();

  if (!messages.includes(successMessage)) {
    throw new Error("Payment success message not found");
  }


  return {
    success: true,
    status: "completed",
    provider: "inet",

    subscriberId: expected.subscriberId,
    amount: expected.amount,
    receiptNumber: expected.receiptNumber,
    transactionId: expected.transactionId,

    recordNumber: null,

    completedAt: new Date().toISOString(),
  };
};
