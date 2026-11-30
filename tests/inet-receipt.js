import assert from "node:assert/strict";

import {
  parseHtml,
} from "../src/utils/html.js";

import {
  verifyHttpPayment,
} from "../src/providers/inet/httpPayment.js";

// Simulated payment receipt
const html = `
<div id="app-data">

  <div>تم إضافة الدفعة بنجاح</div>
  <div>رقم القيد: 10001</div>

  <table>
    <tr>
      <td>رقم الإيصال</td>
      <td>90001</td>
    </tr>

    <tr>
      <td>رقم الهاتف</td>
      <td>134730893</td>
    </tr>

    <tr>
      <td>آخر دفعة</td>
      <td>1</td>
    </tr>
  </table>

</div>
`;

const expected = {
  subscriberId: "TEST-001",
  phone: "013-4730893",
  amount: 1,
  receiptNumber: "90001",
  transactionId: "90001",
};

const $ = parseHtml(html);

// Test correct receipt
const result = verifyHttpPayment($, expected);

assert.equal(result.success, true);
assert.equal(result.status, "completed");
assert.equal(result.recordNumber, "10001");

// Test incorrect amount
assert.throws(() => {
  verifyHttpPayment($, {
    ...expected,
    amount: 2,
  });
}, /Receipt amount mismatch/);

// Test incorrect receipt
assert.throws(() => {
  verifyHttpPayment($, {
    ...expected,
    receiptNumber: "90002",
  });
}, /Receipt number mismatch/);

// Test incorrect phone
assert.throws(() => {
  verifyHttpPayment($, {
    ...expected,
    phone: "013-1234567",
  });
}, /Receipt phone mismatch/);

// Test missing success message
assert.throws(() => {
  const failed = parseHtml(
    html.replace(
      "تم إضافة الدفعة بنجاح",
      "فشل التسديد"
    )
  );

  verifyHttpPayment(failed, expected);
}, /Payment success message not found/);

