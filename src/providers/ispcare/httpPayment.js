import { parseHtml } from "../../utils/html.js";

import { normalizePhone } from "../../utils/phoneUtils.js";

import { providers } from "../../config/providers.js";

import { confirmWithGuard } from "../../services/paymentGuard.js";

// ==========================================
// Payment request storage
// ==========================================

const preparationRequests = new WeakMap();
const confirmationRequests = new WeakMap();

// ==========================================
// Validate provider session
// ==========================================

const requirePaymentSession = (session) => {

  const provider = session?.provider;

  if (!provider || !Object.hasOwn(providers, provider)) {
    throw new Error("Invalid payment session provider");
  }

  const config = providers[provider];

  if (!config.enabled || session.url !== config.url) {
    throw new Error("Payment provider session mismatch");
  }

  if (!session.authenticated) {
    throw new Error(`${provider} session is not authenticated`);
  }

  return provider;
};

// ==========================================
// 1. Open payment page
// ==========================================

export const openHttpPaymentPage = async (
  session,
  subscriber
) => {

  // Validate session

  const provider = requirePaymentSession(session);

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

    throw new Error(`${provider} session expired`);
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
    throw new Error(`${provider} payment form not found`);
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
    actionUrl.origin !== new URL(response.url()).origin ||
    actionUrl.username ||
    actionUrl.password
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

    provider,

    subscriberId,

    fields,

    formPath: actionUrl.pathname + actionUrl.search,

    formFields: form.serializeArray(),

    submitValue: submit.val(),
  };
};

// ==========================================
// 2. Prepare payment
// ==========================================

export const prepareHttpPayment = async (
  session,
  subscriber,
  amount,
  notes = "AeD"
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

  // Set payment notes

  body.set("notes", String(notes));

  // Set submit button

  body.set(
    "submit_1_152",
    paymentPage.submitValue
  );

  // Prevent using final confirmation form

  const action = body.get("pa");

  if (action !== "add_payment") {
    throw new Error("Unexpected payment action");
  }

  const prepared = {
    success: true,

    status: "payment_prepared",

    provider: paymentPage.provider,

    subscriberId: subscriber.subscriberId,

    amount: paymentAmount,

    request: {
      path: paymentPage.formPath,
      method: "POST",
      body,
    },
  };

  // Bind preparation request to provider session

  preparationRequests.set(prepared, {
    session,

    provider: paymentPage.provider,

    path: prepared.request.path,

    body: prepared.request.body.toString(),
  });

  return prepared;
};

// ==========================================
// 3. Confirm financial payment
// ==========================================

export const confirmHttpPayment = async ({
  session,
  store,
  orderId,
  claimId,
  subscriber,
  confirmation,
}) => {

  const provider = requirePaymentSession(session);

  // Validate confirmation

  if (
    confirmation?.success !== true ||
    confirmation.status !== "awaiting_confirmation" ||
    confirmation.provider !== provider
  ) {
    throw new Error("Invalid confirmation");
  }

  // Validate subscriber

  if (
    confirmation.subscriberId !==
    subscriber.subscriberId
  ) {
    throw new Error("Subscriber ID mismatch");
  }

  // Validate payment totals

  if (
    confirmation.fee !== 0 ||
    confirmation.total !== confirmation.amount
  ) {
    throw new Error("Invalid payment totals");
  }

  // Validate transaction reference

  if (
    confirmation.receiptNumber !==
    confirmation.transactionId
  ) {
    throw new Error("Unverified transaction reference");
  }

  const phone = normalizePhone(subscriber.phone);

  // Retrieve private confirmation request

  const stored = confirmationRequests.get(
    confirmation
  );

  if (
    !stored ||
    stored.session !== session ||
    stored.provider !== provider
  ) {
    throw new Error("Confirmation request unavailable");
  }

  const { request } = stored;

  // Validate final request data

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

  // ======================================
  // Payment protection
  // ======================================

  return confirmWithGuard({
    store,

    orderId,

    provider,
    
    claimId,

    confirmation,

    phone,

    sendAndVerify: async () => {

      // Prevent reuse of the confirmation request

      if (
        confirmationRequests.get(confirmation) !== stored
      ) {
        throw new Error(
          "Confirmation request already consumed"
        );
      }

      confirmationRequests.delete(confirmation);

      // Send final financial confirmation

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

      // Check session expiration

      if ($('form[name="loginForm"]').length > 0) {

        session.authenticated = false;

        throw new Error(
          `${provider} session expired during confirmation`
        );
      }

      // Verify final financial result

      try {

        return verifyHttpPayment($, {
          ...confirmation,
          provider,
          phone,
        });

      } catch (error) {

        // Do not save sensitive payment HTML

        console.error(
          `[${provider}] Receipt verification failed:`,
          {
            orderId,
            errorName: error.name,
          }
        );

        throw error;
      }
    },
  });
};

// ==========================================
// 4. Read financial values
// ==========================================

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

  if (
    !Number.isFinite(amount) ||
    amount < 0
  ) {
    throw new Error("Invalid financial amount");
  }

  return amount;
};

// ==========================================
// 5. Validate confirmation page
// ==========================================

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

  // Validate receipt information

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

  // Validate fee and total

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

// ==========================================
// 6. Validate payment totals
// ==========================================

export const validatePaymentTotals = (
  $,
  expectedAmount
) => {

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

// ==========================================
// 7. Submit prepared payment
// ==========================================

export const submitHttpPayment = async (
  session,
  preparedPayment
) => {

  const provider = requirePaymentSession(session);

  // Validate prepared payment

  if (
    preparedPayment?.success !== true ||
    preparedPayment.status !== "payment_prepared" ||
    preparedPayment.provider !== provider
  ) {
    throw new Error("Payment is not prepared");
  }

  // Verify original preparation session

  const storedPreparation = preparationRequests.get(
    preparedPayment
  );

  if (
    !storedPreparation ||
    storedPreparation.session !== session ||
    storedPreparation.provider !== provider
  ) {
    throw new Error(
      "Preparation session mismatch or request unavailable"
    );
  }

  const { request } = preparedPayment;

  // Prevent modifying the original request

  if (
    request.path !== storedPreparation.path ||
    request.body.toString() !== storedPreparation.body
  ) {
    throw new Error("Prepared request was modified");
  }

  // Validate preparation action

  if (
    request.method !== "POST" ||
    request.body.get("pa") !== "add_payment"
  ) {
    throw new Error("Invalid preparation request");
  }

  // Validate subscriber

  if (
    request.body.get("sub_id") !==
    preparedPayment.subscriberId
  ) {
    throw new Error("Subscriber ID mismatch");
  }

  // Validate amount

  if (
    request.body.get("amount") !==
    String(preparedPayment.amount)
  ) {
    throw new Error("Payment amount mismatch");
  }

  let diagnosticStage = "send_preparation";
  let httpStatus = null;
  let flashMessages = [];

  try {

    // Prevent reuse of prepared request

    preparationRequests.delete(preparedPayment);

    // Submit preparation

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

    httpStatus = response.status();

    if (!response.ok()) {
      throw new Error(
        `Preparation HTTP error: ${httpStatus}`
      );
    }

    const html = await response.text();

    const $ = parseHtml(html);

    diagnosticStage = "inspect_preparation_response";
    flashMessages = $("#ispcare-flash .ispcare-flash__item")
      .map((index, element) => $(element).text().replace(/\s+/g, " ").trim())
      .get()
      .map((message) => message.replace(/\d/g, "#").slice(0, 160))
      .slice(0, 3);

    // Check session expiration

    if ($('form[name="loginForm"]').length > 0) {

      session.authenticated = false;

      throw new Error(`${provider} session expired`);
    }

    diagnosticStage = "validate_preparation_response";

    // Validate financial confirmation

    const confirmation = {
      ...validateHttpConfirmation(
        $,
        preparedPayment
      ),

      provider,
    };

    diagnosticStage = "build_confirmation_request";

    // Build final confirmation request

    const finalRequest = buildConfirmationRequest(
      $,
      response.url()
    );

    // Bind final request to the same provider session

    confirmationRequests.set(confirmation, {
      session,

      provider,

      request: finalRequest,
    });

    return confirmation;

  } catch (error) {
    const knownError = /^(Confirmation form not found|Unexpected confirmation action|Confirmation subscriber mismatch|Confirmation amount mismatch|Missing receipt information|Confirmation button not found|Unexpected payment fee|Payment total mismatch|Invalid financial value|Invalid confirmation URL|Invalid confirmation method|Unexpected button overrides|Invalid confirmation button name|Invalid final payment action|Cannot verify financial field:|Invalid confirmation field:|Preparation HTTP error:)/;
    const safeMessage = knownError.test(error.message ?? "")
      ? error.message.replace(/\d/g, "#").slice(0, 160)
      : null;

    console.error(`[${provider}] Preparation verification failed:`, {
      diagnosticStage,
      httpStatus,
      errorName: error.name,
      errorCode: error.code,
      safeMessage,
      flashMessages,
    });

    return {
      success: false,
      status: "verification_required",
      provider,
      subscriberId: preparedPayment.subscriberId,
      amount: preparedPayment.amount,
      reason: "PREPARATION_NOT_VERIFIED",
    };
  }
};

// ==========================================
// 8. Build final confirmation request
// ==========================================

const buildConfirmationRequest = (
  $,
  responseUrl
) => {

  const form = $("#appForm");

  if (form.length !== 1) {
    throw new Error("Confirmation form not found");
  }

  // Validate destination

  const actionUrl = new URL(
    form.attr("action") || responseUrl,
    responseUrl
  );

  if (
    actionUrl.protocol !== "https:" ||
    actionUrl.origin !== new URL(responseUrl).origin ||
    actionUrl.username ||
    actionUrl.password
  ) {
    throw new Error("Invalid confirmation URL");
  }

  // Validate request method

  if (form.attr("method")?.toLowerCase() !== "post") {
    throw new Error("Invalid confirmation method");
  }

  // Find final confirmation button

  const button = form.find(
    'input[type="submit"][value="تأكيد"]'
  );

  if (
    button.length !== 1 ||
    button.is(":disabled")
  ) {
    throw new Error("Confirmation button not found");
  }

  // Prevent unexpected button overrides

  if (
    button.attr("formaction") !== undefined ||
    button.attr("formmethod") !== undefined ||
    button.attr("formenctype") !== undefined
  ) {
    throw new Error("Unexpected button overrides");
  }

  // Build request body

  const body = new URLSearchParams();

  for (const field of form.serializeArray()) {
    body.append(field.name, field.value);
  }

  // Add confirmation button

  const buttonName = button.attr("name");

  if (!buttonName || body.has(buttonName)) {
    throw new Error("Invalid confirmation button name");
  }

  body.append(buttonName, button.val());

  // Validate required confirmation fields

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

  // Ensure final payment action

  if (body.get("pa") !== "add_do_payment") {
    throw new Error("Invalid final payment action");
  }

  return {
    path: actionUrl.pathname + actionUrl.search,

    method: "POST",

    body,
  };
};

// ==========================================
// 9. Verify final payment result
// ==========================================

export const verifyHttpPayment = (
  $,
  expected
) => {

  const provider = expected?.provider;

  // Validate provider

  if (
    !provider ||
    !Object.hasOwn(providers, provider)
  ) {
    throw new Error(
      "Invalid expected payment provider"
    );
  }

  // Expected success message

  const successMessage = "تم إضافة الدفعة بنجاح";

  // Read notification messages

  const messages = $("#ispcare-flash")
    .find('.ispcare-flash__item[role="alert"]')
    .map((index, element) =>
      $(element)
        .text()
        .replace(/\s+/g, " ")
        .trim()
    )
    .get();

  // Verify payment success

  if (!messages.includes(successMessage)) {
    throw new Error(
      "Payment success message not found"
    );
  }

  // Return verified payment result

  return {
    success: true,

    status: "completed",

    provider,

    subscriberId: expected.subscriberId,

    amount: expected.amount,

    receiptNumber: expected.receiptNumber,

    transactionId: expected.transactionId,

    recordNumber: null,

    completedAt: new Date().toISOString(),
  };
};
