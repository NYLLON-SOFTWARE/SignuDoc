import {
  IncomingSigningError,
  type IncomingViewer,
} from "./incoming-signing.ts";
import { logRouteError } from "./security/logging.ts";
import {
  getClientIpAddress,
  getRequestPathname,
  getRequestUserAgent,
} from "./security/request.ts";

// The request handling of POST /api/incoming/{signerId}/link, kept apart from
// the route file so it can be tested without the web server. A signed-in
// person opens a signing link for a document waiting on them (an incoming
// document on the dashboard). POST only: a link that made a new one when it
// was merely fetched would be used up by a prefetch. The answer is the path
// of the signing page, and carries nothing else.

const NO_STORE = { "cache-control": "private, no-store" };
const WINDOW_MS = 10 * 60 * 1000;
/** Links one person may open in all, and for one document, per window. */
export const INCOMING_LINK_LIMIT_PER_USER = 30;
export const INCOMING_LINK_LIMIT_PER_SIGNER = 10;

/**
 * What the handler needs from the web app. The route supplies the real ones;
 * they are given in, not imported, because the session and rate limit code
 * is loaded by Next itself, and this file runs under the plain test runner.
 */
export type IncomingLinkDependencies = {
  /** Counts the request against a limit; the 429 to send when it is over. */
  applyRateLimit: (input: {
    category: string;
    key: string;
    limit: number;
    message: string;
    request: Request;
    userId: string;
    windowMs: number;
  }) => Promise<Response | null>;
  issueLink: (input: {
    ipAddress: string | null;
    signerId: string;
    userAgent: string | null;
    viewer: IncomingViewer;
  }) => Promise<{ path: string }>;
  /** The verified session, or the 401 or 403 to send. */
  requireSession: (
    request: Request,
  ) => Promise<
    Response | { user: { email: string; emailVerified?: boolean; id: string } }
  >;
};

/** One rate limit key from its parts. */
function limitKey(...parts: string[]): string {
  return parts.join(":");
}

export async function handleIncomingLinkRequest(
  request: Request,
  signerId: string,
  dependencies: IncomingLinkDependencies,
): Promise<Response> {
  const sessionResult = await dependencies.requireSession(request);

  if (sessionResult instanceof Response) {
    return sessionResult;
  }

  const session = sessionResult;
  const ipAddress = getClientIpAddress(request.headers);
  const limits = [
    {
      key: limitKey("incoming-link", session.user.id),
      limit: INCOMING_LINK_LIMIT_PER_USER,
    },
    {
      key: limitKey("incoming-link", session.user.id, signerId),
      limit: INCOMING_LINK_LIMIT_PER_SIGNER,
    },
  ];

  for (const { key, limit } of limits) {
    const limited = await dependencies.applyRateLimit({
      category: "incoming_link",
      key,
      limit,
      message:
        "You have opened too many documents for now. Wait and try again.",
      request,
      userId: session.user.id,
      windowMs: WINDOW_MS,
    });

    if (limited) {
      limited.headers.set("cache-control", NO_STORE["cache-control"]);
      return limited;
    }
  }

  try {
    const link = await dependencies.issueLink({
      ipAddress,
      signerId,
      userAgent: getRequestUserAgent(request.headers),
      viewer: {
        email: session.user.email,
        emailVerified: session.user.emailVerified === true,
        userId: session.user.id,
      },
    });

    return Response.json(link, { headers: NO_STORE, status: 200 });
  } catch (error) {
    if (error instanceof IncomingSigningError) {
      return Response.json(
        { error: error.message },
        { headers: NO_STORE, status: error.statusCode },
      );
    }

    logRouteError(error, {
      category: "incoming_link_failure",
      ipAddress,
      message: "Unexpected failure while opening an incoming document.",
      path: getRequestPathname(request),
      userId: session.user.id,
    });

    return Response.json(
      { error: "Unable to open this document." },
      { headers: NO_STORE, status: 500 },
    );
  }
}
