import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export function createPaymentStore(
  file = "data/payments.sqlite"
) {
  const path = resolve(file);

  mkdirSync(dirname(path), {
    recursive: true,
  });

  const db = new DatabaseSync(path, {
    timeout: 5000,
  });

  // Initialize database
// Initialize database
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
`);

try {
  db.exec(`
    BEGIN IMMEDIATE;

    CREATE TABLE IF NOT EXISTS payments (
      order_id TEXT PRIMARY KEY NOT NULL,
      provider TEXT NOT NULL,
      subscriber_id TEXT NOT NULL,

      amount INTEGER NOT NULL CHECK(amount > 0),

      receipt_number TEXT NOT NULL,
      transaction_id TEXT NOT NULL,

      status TEXT NOT NULL CHECK(
        status IN (
          'confirming',
          'verification_required',
          'completed',
          'failed'
        )
      ),

      record_number TEXT,

      updated_at TEXT NOT NULL
        DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS
      one_unresolved_per_subscriber
    ON payments(provider, subscriber_id)
    WHERE status IN (
      'confirming',
      'verification_required'
    );

    DROP INDEX IF EXISTS
      one_unresolved_per_provider;

    CREATE UNIQUE INDEX IF NOT EXISTS
      unique_provider_receipt
    ON payments(provider, receipt_number);

    CREATE UNIQUE INDEX IF NOT EXISTS
      unique_provider_transaction
    ON payments(provider, transaction_id);

    COMMIT;
  `);

} catch (error) {
  try {
    db.exec("ROLLBACK");
  } catch {
    // No active transaction
  }

  db.close();
  throw error;
}
  // Find existing payment
  const getPayment = (orderId) => {
    return db.prepare(`
      SELECT * FROM payments
      WHERE order_id = ?
    `).get(orderId);
  };
  // Reserve payment before final confirmation
  function reserveConfirmation({
    orderId,
    provider,
    subscriberId,
    amount,
    receiptNumber,
    transactionId,
  }) {
    const values = [
      orderId,
      provider,
      subscriberId,
      receiptNumber,
      transactionId,
    ];

    if (
      !values.every(
        (v) =>
          typeof v === "string" &&
          v.trim() &&
          v === v.trim()
      ) ||
      !Number.isSafeInteger(amount) ||
      amount <= 0
    ) {
      throw new Error("Invalid payment details");
    }

    const result = db.prepare(`
      INSERT INTO payments (
        order_id,
        provider,
        subscriber_id,
        amount,
        receipt_number,
        transaction_id,
        status
      )

      VALUES (?, ?, ?, ?, ?, ?, 'confirming')

      ON CONFLICT DO NOTHING
    `).run(
      orderId,
      provider,
      subscriberId,
      amount,
      receiptNumber,
      transactionId
    );

    if (result.changes === 1) {
      return {
        allowed: true,
        status: "confirming",
      };
    }

    const existing = getPayment(orderId);

    if (!existing) {
      return {
        allowed: false,
        reason: "PROVIDER_BUSY_OR_UNRESOLVED",
      };
    }

    if (
      existing.provider !== provider ||
      existing.subscriber_id !== subscriberId ||
      existing.amount !== amount
    ) {
      return {
        allowed: false,
        reason: "ORDER_ID_CONFLICT",
      };
    }

    return {
      allowed: false,
      reason: "ORDER_ALREADY_EXISTS",
      status: existing.status,
    };
  }

  // Mark uncertain payment
  function markVerificationRequired(orderId) {
    const result = db.prepare(`
      UPDATE payments

      SET status = 'verification_required',
          updated_at = CURRENT_TIMESTAMP

      WHERE order_id = ?
        AND status = 'confirming'
    `).run(orderId);

    if (result.changes !== 1) {
      throw new Error("Invalid payment state");
    }
  }

function markCompleted(orderId, receipt) {
  if (
    receipt?.success !== true ||
    receipt.status !== "completed"
  ) {
    throw new Error("Invalid payment receipt");
  }

  const result = db.prepare(`
    UPDATE payments

    SET status = 'completed',
        record_number = ?,
        updated_at = CURRENT_TIMESTAMP

    WHERE order_id = ?
      AND status = 'confirming'
      AND provider = ?
      AND subscriber_id = ?
      AND amount = ?
      AND receipt_number = ?
      AND transaction_id = ?

  `).run(
    receipt.recordNumber ?? null,
    orderId,
    receipt.provider,
    receipt.subscriberId,
    receipt.amount,
    receipt.receiptNumber,
    receipt.transactionId
  );

  if (result.changes !== 1) {
    throw new Error("Payment receipt mismatch");
  }


  return getPayment(orderId);
}
function markReconciledCompleted(orderId, receipt) {
  if (
    receipt?.success !== true ||
    receipt.status !== "completed" ||
    typeof receipt.recordNumber !== "string" ||
    !receipt.recordNumber.trim()
  ) {
    throw new Error("Invalid reconciled receipt");
  }

  const result = db.prepare(`
    UPDATE payments

    SET status = 'completed',
        record_number = ?,
        updated_at = CURRENT_TIMESTAMP

    WHERE order_id = ?
      AND status = 'verification_required'
      AND provider = ?
      AND subscriber_id = ?
      AND amount = ?
      AND receipt_number = ?
      AND transaction_id = ?

  `).run(
    receipt.recordNumber,
    orderId,
    receipt.provider,
    receipt.subscriberId,
    receipt.amount,
    receipt.receiptNumber,
    receipt.transactionId
  );

  if (result.changes !== 1) {
    throw new Error(
      "Reconciled payment receipt mismatch"
    );
  }



  return getPayment(orderId);
}
function getUnresolvedPayment(provider, subscriberId) {
  if (
    typeof subscriberId !== "string" ||
    !subscriberId.trim()
  ) {
    throw new Error("Invalid subscriber ID");
  }

  return db.prepare(`
    SELECT * FROM payments

    WHERE provider = ?
      AND subscriber_id = ?

      AND status IN (
        'confirming',
        'verification_required'
      )

    LIMIT 1
  `).get(provider, subscriberId);
}

return {
  getPayment,
  getUnresolvedPayment,
  reserveConfirmation,
  markVerificationRequired,
  markCompleted,
  markReconciledCompleted,
  close: () => db.close(),
};

}
