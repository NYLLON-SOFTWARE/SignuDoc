import {
  getDb,
  queryMany,
  queryOne,
  withTransaction,
  type DbExecutor,
  type DbPool,
} from "./db/connection.ts";
import { formatEnvelopeOwner } from "./envelope-access.ts";
import { signingLinkLifetimeSeconds } from "./envelope-deadline.ts";
import { recordAuditEvent } from "./services/audit.ts";
import { issueSigningLink } from "./services/signing-links.ts";
import type { EnvSource } from "./utils/env.ts";

// Incoming documents: envelopes sent to the signed-in person, listed on the
// dashboard so they need not find an emailed link.
//
// - Only an account whose email address is verified may see or open any of
//   them. The address is matched exactly, without regard to case, against
//   the signer's own: never by domain or prefix.
// - The list carries no link, token or hash. It names no one but the sender
//   until it is the viewer's turn; then it adds who of the earlier steps
//   has signed (name, role, time), as the completion certificate will. A
//   signer whose turn has not come shows only how many signers are before
//   them.
// - The signing link is made when the person asks for it (see
//   issueIncomingSigningLink). The database keeps only a link's hash, so a
//   new link replaces the one the invitation email carried, as a reminder
//   does, and the envelope's audit trail records it.

/** The most incoming documents one list shows. */
export const MAX_INCOMING_DOCUMENTS = 100;

/** An earlier signer who has finished. Shown only once it is the viewer's turn. */
export type IncomingApproval = {
  name: string;
  role: "approver" | "signer";
  /** When they signed or approved, in seconds. */
  signedAt: number | null;
};

export type IncomingDocument = {
  /**
   * Who of the earlier steps has signed or approved. Only for a document
   * that is ready (every earlier step is then done), never for one waiting.
   */
  approvals: IncomingApproval[];
  /** When the envelope's deadline passes, if it has one. */
  expiresAt: number | null;
  /** Earlier signers still to sign. Only for a document that is waiting. */
  earlierSigners: number;
  /** When the document reached this person, in seconds. */
  receivedAt: number | null;
  /** Approvers review and approve; signers sign. */
  role: "approver" | "signer";
  /** Who sent it, as a name and address. */
  senderLabel: string;
  /** Another signer of this envelope has this person's address too. */
  sharesEmail: boolean;
  /** The signer's own row. Each row sharing the address is its own item. */
  signerId: string;
  /** The name this row signs under, to tell rows sharing one address apart. */
  signerName: string;
  state: "ready" | "waiting";
  title: string;
};

export type IncomingViewer = {
  email: string;
  emailVerified: boolean;
  userId: string;
};

export class IncomingSigningError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = "IncomingSigningError";
    this.statusCode = statusCode;
  }
}

/** An email address as compared: without case or surrounding spaces. */
export function normalizeIncomingEmail(email: string): string {
  return email.trim().toLowerCase();
}

type IncomingRow = {
  earlierSigners: number;
  expiresAt: number | null;
  receivedAt: number | null;
  role: string;
  senderEmail: string;
  senderName: string | null;
  sharesEmail: boolean;
  signerId: string;
  signerName: string;
  status: string;
  title: string;
};

/**
 * The document a row becomes. Built field by field, so nothing else a row
 * might one day carry can reach the page.
 */
export function toIncomingDocument(
  row: IncomingRow,
  approvals: readonly IncomingApproval[] = [],
): IncomingDocument {
  const ready = row.status === "notified";

  return {
    approvals: ready
      ? approvals.map((approval) => ({
          name: approval.name,
          role: approval.role === "approver" ? "approver" : "signer",
          signedAt: approval.signedAt,
        }))
      : [],
    earlierSigners: ready ? 0 : Math.max(0, row.earlierSigners),
    expiresAt: row.expiresAt,
    receivedAt: row.receivedAt,
    role: row.role === "approver" ? "approver" : "signer",
    senderLabel: formatEnvelopeOwner({
      ownerEmail: row.senderEmail,
      ownerName: row.senderName,
    }),
    sharesEmail: row.sharesEmail === true,
    signerId: row.signerId,
    signerName: row.signerName,
    state: ready ? "ready" : "waiting",
    title: row.title,
  };
}

/** The incoming documents one list shows, and whether more were left out. */
export type IncomingList = {
  documents: IncomingDocument[];
  /** More than the limit were waiting; the oldest of them are not shown. */
  truncated: boolean;
};

/**
 * The envelopes waiting on this person: ones where they can act now first,
 * then ones still waiting for an earlier signer. Nothing for an account
 * whose email address is not verified. When more than `limit` are waiting,
 * the first `limit` are returned and `truncated` says so, so the page can
 * tell the person instead of cutting the list off silently.
 */
export async function listIncoming(
  viewer: IncomingViewer,
  database: DbExecutor = getDb(),
  options: { limit?: number; now?: number } = {},
): Promise<IncomingList> {
  const email = normalizeIncomingEmail(viewer.email);
  const limit = Math.max(1, options.limit ?? MAX_INCOMING_DOCUMENTS);
  const now = options.now ?? Math.floor(Date.now() / 1000);

  if (viewer.emailVerified !== true || !email) {
    return { documents: [], truncated: false };
  }

  const rows = await queryMany<IncomingRow>(
    database,
    `
      SELECT
        s.id AS "signerId",
        s.name AS "signerName",
        s.role,
        s.status,
        e.title,
        e.expires_at AS "expiresAt",
        COALESCE(s.last_notified_at, s.turn_started_at, e.sent_at)
          AS "receivedAt",
        sender.email AS "senderEmail",
        sender.name AS "senderName",
        (
          SELECT count(*)::int
          FROM signers earlier
          WHERE earlier.envelope_id = e.id
            AND earlier.role IN ('signer', 'approver')
            AND earlier.status <> 'signed'
            AND COALESCE(earlier.signing_step, earlier.sign_order)
              < COALESCE(s.signing_step, s.sign_order)
        ) AS "earlierSigners",
        (
          SELECT count(*) > 1
          FROM signers mine
          WHERE mine.envelope_id = e.id
            AND mine.role IN ('signer', 'approver')
            AND lower(btrim(mine.email)) = $1
        ) AS "sharesEmail"
      FROM signers s
      JOIN envelopes e ON e.id = s.envelope_id
      JOIN public."user" sender ON sender.id = e.user_id
      WHERE lower(btrim(s.email)) = $1
        AND s.role IN ('signer', 'approver')
        AND s.status IN ('pending', 'notified')
        AND e.status = 'sent'
        AND e.delivery = 'email'
        AND (e.expires_at IS NULL OR e.expires_at > $2)
      ORDER BY
        (s.status = 'notified') DESC,
        COALESCE(s.last_notified_at, s.turn_started_at, e.sent_at) DESC NULLS LAST,
        s.id
      LIMIT $3
    `,
    // One more than shown, to know whether anything was left out.
    [email, now, limit + 1],
  );
  const shown = rows.slice(0, limit);
  const approvals = await listApprovalsForReady(
    database,
    shown.filter((row) => row.status === "notified").map((row) => row.signerId),
  );

  return {
    documents: shown.map((row) =>
      toIncomingDocument(row, approvals.get(row.signerId) ?? []),
    ),
    truncated: rows.length > limit,
  };
}

/** The same list, without the note on whether it was cut short. */
export async function listIncomingForUser(
  viewer: IncomingViewer,
  database: DbExecutor = getDb(),
  now: number = Math.floor(Date.now() / 1000),
): Promise<IncomingDocument[]> {
  return (await listIncoming(viewer, database, { now })).documents;
}

/**
 * For each of these signer rows (ones whose turn it is), the signers and
 * approvers of strictly earlier steps who have signed, oldest first. One
 * query for all rows. Copy recipients, the same step and later steps never
 * match.
 */
async function listApprovalsForReady(
  database: DbExecutor,
  readySignerIds: readonly string[],
): Promise<Map<string, IncomingApproval[]>> {
  const bySigner = new Map<string, IncomingApproval[]>();

  if (readySignerIds.length === 0) {
    return bySigner;
  }

  const rows = await queryMany<{
    forSignerId: string;
    name: string;
    role: string;
    signedAt: number | null;
  }>(
    database,
    `
      SELECT
        s.id AS "forSignerId",
        earlier.name,
        earlier.role,
        earlier.signed_at AS "signedAt"
      FROM signers s
      JOIN signers earlier ON earlier.envelope_id = s.envelope_id
      WHERE s.id = ANY($1::text[])
        AND s.status = 'notified'
        AND earlier.role IN ('signer', 'approver')
        AND earlier.status = 'signed'
        AND COALESCE(earlier.signing_step, earlier.sign_order)
          < COALESCE(s.signing_step, s.sign_order)
      ORDER BY earlier.signed_at NULLS LAST,
        COALESCE(earlier.signing_step, earlier.sign_order), earlier.id
    `,
    [readySignerIds],
  );

  for (const row of rows) {
    const list = bySigner.get(row.forSignerId) ?? [];

    list.push({
      name: row.name,
      role: row.role === "approver" ? "approver" : "signer",
      signedAt: row.signedAt,
    });
    bySigner.set(row.forSignerId, list);
  }

  return bySigner;
}

/**
 * A new signing link for one signer row of the viewer's, for them to open
 * now. Everything is checked again under the envelope's lock, whatever the
 * page showed: the viewer's verified address is the signer's, the envelope
 * is out for signature on a deadline that has not passed, and it is this
 * signer's turn. The link the invitation carried stops working, and the
 * envelope's audit trail records the new one.
 *
 * A row that is not the viewer's gets the same answer as one that does not
 * exist.
 */
export async function issueIncomingSigningLink(
  input: {
    ipAddress?: string | null;
    signerId: string;
    userAgent?: string | null;
    viewer: IncomingViewer;
  },
  options: { database?: DbPool; env?: EnvSource; now?: number } = {},
): Promise<{ path: string }> {
  const { viewer } = input;
  const email = normalizeIncomingEmail(viewer.email);
  const notFound = () => new IncomingSigningError("Document not found.", 404);

  if (viewer.emailVerified !== true) {
    throw new IncomingSigningError(
      "Verify your email address before continuing.",
      403,
    );
  }

  if (!email) {
    throw notFound();
  }

  return withTransaction(async (tx) => {
    const now = options.now ?? Math.floor(Date.now() / 1000);
    const located = await queryOne<{ envelopeId: string }>(
      tx,
      `SELECT envelope_id AS "envelopeId" FROM signers WHERE id = $1`,
      [input.signerId],
    );

    if (!located) {
      throw notFound();
    }

    // The envelope first, then the signer, as signing and reminders do. A
    // signature or a deadline change that holds the envelope finishes
    // before this reads anything.
    const envelope = await queryOne<{
      delivery: string;
      expiresAt: number | null;
      status: string;
    }>(
      tx,
      `
        SELECT delivery, status, expires_at AS "expiresAt"
        FROM envelopes WHERE id = $1
        FOR NO KEY UPDATE
      `,
      [located.envelopeId],
    );

    if (!envelope) {
      throw notFound();
    }

    const signer = await queryOne<{
      email: string;
      id: string;
      name: string;
      role: string;
      signOrder: number;
      signingStep: number | null;
      status: string;
    }>(
      tx,
      `
        SELECT id, name, email, role, status,
          sign_order AS "signOrder", signing_step AS "signingStep"
        FROM signers
        WHERE id = $1 AND envelope_id = $2
        FOR UPDATE
      `,
      [input.signerId, located.envelopeId],
    );

    // Not the viewer's: no more said than for a row that is not there.
    if (
      !signer ||
      !["signer", "approver"].includes(signer.role) ||
      normalizeIncomingEmail(signer.email) !== email
    ) {
      throw notFound();
    }

    if (envelope.delivery !== "email") {
      throw new IncomingSigningError(
        "This document is signed in another app.",
        409,
      );
    }

    if (
      envelope.status !== "sent" ||
      (envelope.expiresAt !== null && envelope.expiresAt <= now)
    ) {
      throw new IncomingSigningError(
        "This document is not out for signature any more.",
        409,
      );
    }

    if (signer.status !== "notified") {
      throw new IncomingSigningError(
        signer.status === "pending"
          ? "It is not your turn to sign yet."
          : "You have already finished this document.",
        409,
      );
    }

    // The turn is also checked against the signing order, not only the
    // status: nobody of an earlier step may still be unsigned.
    const earlier = await queryOne<{ count: number }>(
      tx,
      `
        SELECT count(*)::int AS count
        FROM signers
        WHERE envelope_id = $1
          AND role IN ('signer', 'approver')
          AND status <> 'signed'
          AND COALESCE(signing_step, sign_order) < $2
      `,
      [
        located.envelopeId,
        signer.signingStep !== null && signer.signingStep > 0
          ? signer.signingStep
          : signer.signOrder,
      ],
    );

    if ((earlier?.count ?? 0) > 0) {
      throw new IncomingSigningError("It is not your turn to sign yet.", 409);
    }

    const link = await issueSigningLink(
      {
        expiresInSeconds: signingLinkLifetimeSeconds(envelope.expiresAt, now),
        issuedAt: now,
      },
      { env: options.env },
    );
    const updated = await tx.query(
      `
        UPDATE signers
        SET signing_token_hash = $1, signing_token_expires_at = $2,
            updated_at = $3
        WHERE id = $4 AND envelope_id = $5 AND status = 'notified'
      `,
      [link.tokenHash, link.exp, now, signer.id, located.envelopeId],
    );

    if ((updated.rowCount ?? 0) !== 1) {
      throw new IncomingSigningError(
        "You have already finished this document.",
        409,
      );
    }

    await recordAuditEvent(
      {
        actorEmail: viewer.email.trim(),
        actorType: "signer",
        createdAt: now,
        envelopeId: located.envelopeId,
        event: "signing_link_issued",
        ipAddress: input.ipAddress ?? null,
        metadata: {
          method: "account_session",
          signerEmail: signer.email,
          signerId: signer.id,
          signerName: signer.name,
          signerOrder: signer.signOrder,
        },
        userAgent: input.userAgent ?? null,
      },
      tx,
    );

    return { path: `/sign/${link.token}` };
  }, options.database ?? getDb());
}
