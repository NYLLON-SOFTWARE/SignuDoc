import { NextResponse } from "next/server";

import { getAuthSessionFromHeaders } from "@/lib/auth/server";
import { getDb } from "@/lib/db/connection";
import { MAX_DRAWN_SIGNATURE_BYTES } from "@/lib/schemas/field";
import { readLimitedBody } from "@/lib/utils/limited-body";
import {
  SavedSignatureError,
  hasConfirmedEmail,
  removeAccountImage,
  saveAccountImage,
  type SavedImageKind,
} from "@/lib/saved-signature";

/**
 * PUT keeps the signed-in account's signature or stamp, DELETE removes it.
 * Only for an account that confirmed its email address.
 */
export function accountImageHandlers(kind: SavedImageKind) {
  const unconfirmed = `Confirm your email address to keep a ${kind}.`;

  async function PUT(request: Request) {
    const session = await getAuthSessionFromHeaders(request.headers);

    if (!session) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    if (!hasConfirmedEmail(session.user)) {
      return NextResponse.json({ error: unconfirmed }, { status: 403 });
    }

    // Base64 grows the image by a third; 4 KB covers the data URL prefix and JSON.
    const body = await readLimitedBody(
      request,
      Math.ceil(MAX_DRAWN_SIGNATURE_BYTES / 3) * 4 + 4096,
    );

    if (!body) {
      return NextResponse.json(
        { error: `The ${kind} image is too large.` },
        { status: 413 },
      );
    }

    let payload: { imageDataUrl?: unknown } | null = null;

    try {
      payload = JSON.parse(new TextDecoder().decode(body));
    } catch {
      payload = null;
    }

    try {
      await saveAccountImage(
        kind,
        session.user.id,
        payload?.imageDataUrl,
        getDb(),
      );
    } catch (error) {
      if (error instanceof SavedSignatureError) {
        return NextResponse.json(
          { error: error.message },
          { status: error.statusCode },
        );
      }

      return NextResponse.json(
        { error: `Unable to save your ${kind}.` },
        { status: 500 },
      );
    }

    return new NextResponse(null, { status: 204 });
  }

  async function DELETE(request: Request) {
    const session = await getAuthSessionFromHeaders(request.headers);

    if (!session) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    if (!hasConfirmedEmail(session.user)) {
      return NextResponse.json({ error: unconfirmed }, { status: 403 });
    }

    await removeAccountImage(kind, session.user.id, getDb());

    return new NextResponse(null, { status: 204 });
  }

  return { DELETE, PUT };
}
