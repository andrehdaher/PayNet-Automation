import { DatabaseSync } from "node:sqlite";

const db = new DatabaseSync(
  "data/payments.sqlite",
  {
    readOnly: true,
  }
);

try {
  const payments = db.prepare(`
    SELECT
      order_id,
      provider,
      subscriber_id,
      amount,
      status,
      receipt_number,
      updated_at
    FROM payments
    ORDER BY updated_at DESC
  `).all();

  console.table(payments);

  const summary = db.prepare(`
    SELECT status, COUNT(*) AS total
    FROM payments
    GROUP BY status
  `).all();

  console.log("Payment summary:");

  console.table(summary);

  console.log("Total payments:", payments.length);

} finally {
  db.close();
}