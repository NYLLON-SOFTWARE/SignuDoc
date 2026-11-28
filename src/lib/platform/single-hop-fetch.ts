// One HTTP request to a URL that came from outside the app (a webhook URL an
// administrator typed in, an OCSP or CRL address read from a certificate),
// for platforms where `fetch` is the only way out: Cloudflare Workers.
//
// On a Node server those requests go through node:http with a `lookup`
// that resolves the name, refuses private addresses, and pins the
// connection to the address it checked (see webhooks/safe-post.ts and
// services/pdf-ltv.ts). Workers support neither `lookup` nor
// `createConnection`, so there the name cannot be pinned. What still holds:
//
// - The caller refuses non-http(s) URLs and private addresses written as
//   such (isPrivateAddress on the hostname) before calling this.
// - Redirects are not followed here; the caller sees each one and checks
//   the next URL the same way.
// - The answer is read up to a size limit and no further.
//
// And the risk the pinning guards against is smaller on Workers: a Worker
// runs on Cloudflare's network, not inside the network the app's database
// or a cloud metadata service lives in, and its fetch() cannot reach
// loopback or private addresses unless a binding (Tunnel, VPC) is set up for
// it. See docs/cloudflare-workers.md.

export type SingleHopResponse = {
  body: Uint8Array;
  /** Where a 3xx answer points, as sent. */
  location: string | null;
  status: number;
  /** True when the answer was longer than maxBytes and was cut off. */
  truncated: boolean;
};

export async function fetchSingleHop(
  url: URL,
  {
    body,
    headers = {},
    maxBytes,
    method,
    signal,
  }: {
    body?: Uint8Array;
    headers?: Record<string, string>;
    maxBytes: number;
    method: "GET" | "POST";
    signal: AbortSignal;
  },
): Promise<SingleHopResponse> {
  const response = await fetch(url, {
    // A copy with its own ArrayBuffer, which is what BodyInit accepts.
    body: body ? new Uint8Array(body) : undefined,
    // Fresh each time; a cached answer could be stale revocation data.
    cache: "no-store",
    headers,
    method,
    redirect: "manual",
    signal,
  });
  const location = response.headers.get("location");

  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();

    return {
      body: new Uint8Array(0),
      location,
      status: response.status,
      truncated: false,
    };
  }

  const declared = Number(response.headers.get("content-length") ?? "0");

  if (declared > maxBytes) {
    await response.body?.cancel();

    return {
      body: new Uint8Array(0),
      location,
      status: response.status,
      truncated: true,
    };
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  if (response.body) {
    const reader = response.body.getReader();

    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      chunks.push(value);
      total += value.byteLength;

      if (total > maxBytes) {
        truncated = true;
        await reader.cancel();
        break;
      }
    }
  }

  const joined = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;

  for (const chunk of chunks) {
    const part = chunk.subarray(0, joined.byteLength - offset);

    joined.set(part, offset);
    offset += part.byteLength;

    if (offset >= joined.byteLength) {
      break;
    }
  }

  return { body: joined, location, status: response.status, truncated };
}
