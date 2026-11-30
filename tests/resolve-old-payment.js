import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

const path = resolve("data/payments.sqlite");

const db = new DatabaseSync(path);

const backup = resolve(
  `data/payments-backup-${Date.now()}.sqlite`
);

try {
  // Create database backup
  db.prepare("VACUUM INTO ?").run(backup);


  // Read existing table structure
  const schema = db.prepare(`
    SELECT sql FROM sqlite_schema
    WHERE type = 'table'
    AND name = 'payments'
  `).get().sql;

  const oldCheck =
    /CHECK\s*\(\s*status\s+IN\s*\(\s*'confirming'\s*,\s*'verification_required'\s*,\s*'completed'\s*\)\s*\)/i;

  if (!oldCheck.test(schema)) {
    throw new Error("Unexpected database structure");
  }

  // Preserve existing indexes
  const indexes = db.prepare(`
    SELECT sql FROM sqlite_schema
    WHERE type = 'index'
    AND tbl_name = 'payments'
    AND sql IS NOT NULL
  `).all();

  const newSchema = schema
    .replace(
      oldCheck,
      `CHECK(status IN (
        'confirming',
        'verification_required',
        'completed',
        'failed'
      ))`
    )
    .replace(
      /^CREATE TABLE (?:IF NOT EXISTS )?payments\b/i,
      "CREATE TABLE payments_new"
    );

  if (!newSchema.startsWith("CREATE TABLE payments_new")) {
    throw new Error("Unexpected table definition");
  }

  db.exec("BEGIN IMMEDIATE");

  try {
    // Migrate existing data
    db.exec(newSchema);

    db.exec(`
      INSERT INTO payments_new
      SELECT * FROM payments;

      DROP TABLE payments;

      ALTER TABLE payments_new
      RENAME TO payments;
    `);

    // Restore indexes
    for (const index of indexes) {
      db.exec(index.sql);
    }

    // Resolve the verified unsuccessful test payment
    const result = db.prepare(`
      UPDATE payments
      SET status = 'failed',
          updated_at = CURRENT_TIMESTAMP
      WHERE order_id = ?
        AND provider = ?
        AND subscriber_id = ?
        AND receipt_number = ?
        AND transaction_id = ?
        AND amount = ?
        AND status = 'verification_required'
        AND record_number IS NULL
    `).run(
      "INET-LIVE-001",
      "inet",
      "780675",
      "4291499491226",
      "4291499491226",
      1
    );

    if (result.changes !== 1) {
      throw new Error("Payment information mismatch");
    }

    db.exec("COMMIT");


    console.table(
      db.prepare("SELECT * FROM payments").all()
    );

  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

} finally {
  db.close();
}