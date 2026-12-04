import { getDb, queryOne, type DbExecutor } from "../db/connection.ts";

// SendGrid has no server-side Idempotency-Key like Resend. Scheduled expiry
// and retention notices pass a key so a retry after "accepted by the
// provider, failed to record" does not email the same person twice. Keys
// are kept for a day, matching the API idempotency window.

export const EMAIL_SEND_IDEMPOTENCY_WINDOW_SECONDS = 24 * 60 * 60;

export type EmailSendIdempotencyRecord = {
  messageId: string | null;
};

/** A prior successful send under this key, if one is still within the window. */
export async function findEmailSendIdempotency(
  key: string,
  database: DbExecutor = getDb(),
  now: number = Math.floor(Date.now() / 1000),
): Promise<EmailSendIdempotencyRecord | null> {
  return queryOne<EmailSendIdempotencyRecord>(
    database,
    `
      SELECT message_id AS "messageId"
      FROM email_send_idempotency
      WHERE idempotency_key = $1
        AND created_at > $2
        AND message_id IS NOT NULL
    `,
    [key, now - EMAIL_SEND_IDEMPOTENCY_WINDOW_SECONDS],
  );
}

/** Remembers a successful delivery so a later retry with the same key is a no-op. */
export async function recordEmailSendIdempotency(
  key: string,
  messageId: string | undefined,
  database: DbExecutor = getDb(),
  now: number = Math.floor(Date.now() / 1000),
): Promise<void> {
  await database.query(
    `
      INSERT INTO email_send_idempotency (idempotency_key, message_id, created_at)
      VALUES ($1, $2, $3)
      ON CONFLICT (idempotency_key) DO UPDATE
        SET message_id = COALESCE(EXCLUDED.message_id, email_send_idempotency.message_id),
            created_at = EXCLUDED.created_at
    `,
    [key, messageId ?? null, now],
  );
}

/** Drops keys older than the window. Called from the daily retention job. */
export async function deleteExpiredEmailSendIdempotency(
  database: DbExecutor = getDb(),
  now: number = Math.floor(Date.now() / 1000),
): Promise<number> {
  const result = await database.query(
    `
      DELETE FROM email_send_idempotency
      WHERE created_at <= $1
    `,
    [now - EMAIL_SEND_IDEMPOTENCY_WINDOW_SECONDS],
  );

  return result.rowCount ?? 0;
}
