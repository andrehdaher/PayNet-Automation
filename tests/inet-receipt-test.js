import { readFileSync } from "node:fs";

import { parseHtml } from "../src/utils/html.js";

import {
  verifyHttpPayment,
} from "../src/providers/inet/httpPayment.js";

try {
  const html = readFileSync(
    "data/inet-final-response.html",
    "utf8"
  );

  const $ = parseHtml(html);

  const result = verifyHttpPayment($, {
    subscriberId: "780675",
    phone: "4730893",
    amount: 1,
    receiptNumber: "4291499491227",
    transactionId: "4291499491227",
  });

  console.table(result);

} catch (error) {
  console.error("Verification failed:", error.message);
}