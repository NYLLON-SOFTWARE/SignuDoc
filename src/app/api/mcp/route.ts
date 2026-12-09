import { MAX_JSON_BODY_BYTES, readBodyWithin } from "@/lib/api/body";
import { apiError, apiJson, bodyTooLarge } from "@/lib/api/http";
import { handleApi } from "@/lib/api/route";
import { signLink } from "@/lib/api/signed-links";
import { pendingUploadKeyFor } from "@/lib/api/uploads";
import { authenticateApiKey, readBearerToken } from "@/lib/api-keys";
import { actAs, delegatedPrincipal, requireApiKey } from "@/lib/auth/api-key";
import { protectedResourceMetadataUrl } from "@/lib/auth/mcp-oauth";
import {
  authenticateMcpAccessToken,
  getMcpOAuthServer,
} from "@/lib/auth/mcp-token";
import { TOOLS } from "@/lib/mcp/tools";
import { readPendingUpload } from "@/lib/services/pending-uploads";
import { extractPdfText, findPdfText } from "@/lib/services/pdf-text";
import { createStorageService } from "@/lib/services/storage";
import { MAX_UPLOAD_SIZE_BYTES } from "@/lib/types/domain";

import * as envelope from "../v1/envelopes/[id]/route";
import * as events from "../v1/envelopes/[id]/events/route";
import * as files from "../v1/envelopes/[id]/files/[file]/route";
import * as remind from "../v1/envelopes/[id]/remind/route";
import * as send from "../v1/envelopes/[id]/send/route";
import * as voidRoute from "../v1/envelopes/[id]/void/route";
import * as envelopes from "../v1/envelopes/route";
import * as me from "../v1/me/route";
import * as templateEnvelopes from "../v1/templates/[id]/envelopes/route";
import * as templates from "../v1/templates/route";
import * as uploadById from "../v1/uploads/[id]/route";
import * as uploads from "../v1/uploads/route";

// MCP over Streamable HTTP, stateless: every POST carries one JSON-RPC
// message and gets one JSON answer. The bearer is an API key or an OAuth
// access token. Each tool runs the matching /api/v1 handler, so scopes,
// limits and audit records are the API's own.

const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "signudoc", version: "1" };
const INSTRUCTIONS = [
  "SignuDoc sends PDFs for electronic signature.",
  "To send a document: upload_pdf, then create_envelope with signers and fields.",
  "Place fields by anchor text where the PDF has a label or name next to the signature spot; check with pdf_text first if unsure.",
  "Without send, the envelope stays a draft the sender can review in the web app.",
].join(" ");

type RpcMessage = {
  id?: number | string | null;
  jsonrpc?: string;
  method?: string;
  params?: Record<string, unknown>;
};

type ToolResult = {
  content: Array<Record<string, unknown>>;
  isError?: boolean;
};

type Handler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;

// A base64 PDF at the upload limit, and the rest of the message.
const MAX_MESSAGE_BYTES =
  Math.ceil(MAX_UPLOAD_SIZE_BYTES / 3) * 4 + MAX_JSON_BODY_BYTES;
const MAX_LINES_RETURNED = 2000;
const MAX_EMBEDDED_FILE_BYTES = 3 * 1024 * 1024;

export async function POST(request: Request) {
  // The key is checked before the body is read, so only a key holder can
  // make the install read a large one.
  // Only looked up here: each tool's own handler counts the request against
  // the key's limit. A missing or bad key gets requireApiKey's 401, which
  // counts the failed attempt.
  const token = readBearerToken(request.headers);
  const oauth = token ? await authenticateMcpAccessToken(token) : null;

  if (oauth) {
    actAs(request, oauth);
  } else if (!token || !(await authenticateApiKey(token))) {
    const refused = await requireApiKey(request, "read");

    if (refused instanceof Response) {
      return withOAuthChallenge(refused);
    }
  }

  const raw = await readBodyWithin(request, MAX_MESSAGE_BYTES);

  if (!raw) {
    return bodyTooLarge();
  }

  let message: RpcMessage;

  try {
    message = JSON.parse(new TextDecoder().decode(raw)) as RpcMessage;
  } catch {
    return rpcError(null, -32700, "Parse error");
  }

  if (Array.isArray(message) || typeof message !== "object" || !message) {
    return rpcError(null, -32600, "Send one JSON-RPC message per request.");
  }

  const id = message.id ?? null;

  if (message.id === undefined) {
    return new Response(null, { status: 202 });
  }

  switch (message.method) {
    case "initialize": {
      const asked = message.params?.protocolVersion;

      return rpcResult(id, {
        capabilities: { tools: {} },
        instructions: INSTRUCTIONS,
        protocolVersion:
          typeof asked === "string" && PROTOCOL_VERSIONS.includes(asked)
            ? asked
            : PROTOCOL_VERSIONS[0],
        serverInfo: SERVER_INFO,
      });
    }
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: TOOLS });
    case "tools/call": {
      const name = message.params?.name;
      const args = (message.params?.arguments ?? {}) as Record<string, unknown>;

      if (
        typeof name !== "string" ||
        !TOOLS.some((tool) => tool.name === name)
      ) {
        return rpcError(id, -32602, `Unknown tool: ${String(name)}`);
      }

      const result = await callTool(request, name, args);

      return result instanceof Response ? result : rpcResult(id, result);
    }
    default:
      return rpcError(
        id,
        -32601,
        `Method not found: ${String(message.method)}`,
      );
  }
}

export function GET() {
  return new Response(null, { headers: { allow: "POST" }, status: 405 });
}

export function DELETE() {
  return new Response(null, { headers: { allow: "POST" }, status: 405 });
}

function rpcResult(id: RpcMessage["id"], result: unknown) {
  return apiJson({ id, jsonrpc: "2.0", result });
}

function rpcError(id: RpcMessage["id"], code: number, message: string) {
  return apiJson({ error: { code, message }, id, jsonrpc: "2.0" });
}

function text(value: unknown, isError = false): ToolResult {
  return {
    content: [
      {
        text:
          typeof value === "string" ? value : JSON.stringify(value, null, 2),
        type: "text",
      },
    ],
    ...(isError ? { isError: true } : {}),
  };
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Runs an /api/v1 handler as if the client had called it with its key. */
async function forward(
  original: Request,
  handler: Handler,
  init: {
    body?: BodyInit;
    contentType?: string;
    idempotencyKey?: string;
    method: string;
    params?: Record<string, string>;
    path: string;
  },
): Promise<Response> {
  const headers = new Headers(original.headers);

  for (const name of [
    "content-length",
    "content-type",
    "idempotency-key",
    "accept",
  ]) {
    headers.delete(name);
  }

  if (init.contentType) {
    headers.set("content-type", init.contentType);
  }

  if (init.idempotencyKey) {
    headers.set("idempotency-key", init.idempotencyKey);
  }

  const principal = delegatedPrincipal(original);

  if (principal) {
    headers.delete("authorization");
  }

  const request = new Request(new URL(init.path, original.url), {
    body: init.body,
    headers,
    method: init.method,
  });

  if (principal) {
    actAs(request, principal);
  }

  return handler(request, { params: Promise.resolve(init.params ?? {}) });
}

// RFC 9728: the resource_metadata pointer is how MCP clients discover OAuth.
async function withOAuthChallenge(response: Response): Promise<Response> {
  if (response.status !== 401) {
    return response;
  }

  const server = await getMcpOAuthServer();

  if (!server) {
    return response;
  }

  const headers = new Headers(response.headers);
  const metadata = protectedResourceMetadataUrl(server.resource);

  headers.set(
    "www-authenticate",
    `Bearer realm="signudoc", resource_metadata="${metadata}"`,
  );

  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
}

/** A tool result from an API response: its JSON, or its error message. */
async function fromApi(response: Response): Promise<ToolResult | Response> {
  if (response.status === 401) {
    return response;
  }

  const body = (await response.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;

  if (!response.ok) {
    return text(
      `SignuDoc answered ${String(response.status)}: ${body?.error?.message ?? response.statusText}`,
      true,
    );
  }

  return text(body ?? {});
}

function json(value: unknown): { body: string; contentType: string } {
  return { body: JSON.stringify(value), contentType: "application/json" };
}

function without<T extends Record<string, unknown>>(
  value: T,
  ...keys: string[]
) {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  );
}

async function callTool(
  request: Request,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolResult | Response> {
  const id = encodeURIComponent(str(args.id));

  switch (name) {
    case "whoami":
      return fromApi(
        await forward(request, me.GET as Handler, {
          method: "GET",
          path: "/api/v1/me",
        }),
      );

    case "upload_pdf":
      return uploadPdf(request, str(args.pdfBase64));

    case "pdf_text":
      return pdfText(request, args);

    case "create_envelope":
      return fromApi(
        await forward(request, envelopes.POST as Handler, {
          ...json(without(args, "idempotencyKey")),
          idempotencyKey: str(args.idempotencyKey) || undefined,
          method: "POST",
          path: "/api/v1/envelopes",
        }),
      );

    case "send_envelope":
      return fromApi(
        await forward(request, send.POST as Handler, {
          ...json(without(args, "id", "idempotencyKey")),
          idempotencyKey: str(args.idempotencyKey) || undefined,
          method: "POST",
          params: { id: str(args.id) },
          path: `/api/v1/envelopes/${id}/send`,
        }),
      );

    case "list_envelopes": {
      const query = new URLSearchParams();

      for (const key of ["cursor", "limit", "status"]) {
        if (args[key] !== undefined) {
          query.set(key, String(args[key]));
        }
      }

      return fromApi(
        await forward(request, envelopes.GET as Handler, {
          method: "GET",
          path: `/api/v1/envelopes?${query.toString()}`,
        }),
      );
    }

    case "get_envelope":
      return fromApi(
        await forward(request, envelope.GET as Handler, {
          method: "GET",
          params: { id: str(args.id) },
          path: `/api/v1/envelopes/${id}`,
        }),
      );

    case "envelope_events":
      return fromApi(
        await forward(request, events.GET as Handler, {
          method: "GET",
          params: { id: str(args.id) },
          path: `/api/v1/envelopes/${id}/events`,
        }),
      );

    case "remind_signers":
      return fromApi(
        await forward(request, remind.POST as Handler, {
          ...json({}),
          method: "POST",
          params: { id: str(args.id) },
          path: `/api/v1/envelopes/${id}/remind`,
        }),
      );

    case "void_envelope":
      return fromApi(
        await forward(request, voidRoute.POST as Handler, {
          ...json(args.reason === undefined ? {} : { reason: args.reason }),
          method: "POST",
          params: { id: str(args.id) },
          path: `/api/v1/envelopes/${id}/void`,
        }),
      );

    case "delete_draft": {
      const response = await forward(request, envelope.DELETE as Handler, {
        method: "DELETE",
        params: { id: str(args.id) },
        path: `/api/v1/envelopes/${id}`,
      });

      return response.status === 204 ? text("Deleted.") : fromApi(response);
    }

    case "list_templates":
      return fromApi(
        await forward(request, templates.GET as Handler, {
          method: "GET",
          path: "/api/v1/templates",
        }),
      );

    case "create_from_template": {
      const templateId = str(args.templateId);

      return fromApi(
        await forward(request, templateEnvelopes.POST as Handler, {
          ...json(without(args, "templateId", "idempotencyKey")),
          idempotencyKey: str(args.idempotencyKey) || undefined,
          method: "POST",
          params: { id: templateId },
          path: `/api/v1/templates/${encodeURIComponent(templateId)}/envelopes`,
        }),
      );
    }

    case "download_file": {
      const file = str(args.file);
      const response = await forward(request, files.GET as Handler, {
        method: "GET",
        params: { file, id: str(args.id) },
        path: `/api/v1/envelopes/${id}/files/${encodeURIComponent(file)}`,
      });

      if (!response.ok) {
        return fromApi(response);
      }

      const path = `/api/v1/envelopes/${id}/files/${encodeURIComponent(file)}`;
      const size = Number(response.headers.get("content-length") ?? NaN);
      const bytes =
        size > MAX_EMBEDDED_FILE_BYTES
          ? null
          : new Uint8Array(await response.arrayBuffer());

      // Base64 in a buffered JSON answer grows by a third; a larger file is
      // fetched from the file endpoint, which streams it.
      if (!bytes || bytes.byteLength > MAX_EMBEDDED_FILE_BYTES) {
        await response.body?.cancel().catch(() => undefined);

        const principal = delegatedPrincipal(request);
        const curl = principal
          ? `curl -fsS -o ${file}.pdf "${signLink(new URL(path, request.url), principal.user.id).toString()}"`
          : `curl -fsS -H "Authorization: Bearer $SIGNUDOC_API_KEY" -o ${file}.pdf "${new URL(path, request.url).toString()}"`;

        return text({
          curl,
          next: "The file is too large to return here; download it with this command.",
        });
      }

      return {
        content: [
          {
            resource: {
              blob: Buffer.from(bytes).toString("base64"),
              mimeType:
                response.headers.get("content-type") ?? "application/pdf",
              uri: new URL(path, request.url).toString(),
            },
            type: "resource",
          },
        ],
      };
    }
  }

  return text(`Unknown tool: ${name}`, true);
}

async function uploadPdf(
  request: Request,
  pdfBase64: string,
): Promise<ToolResult | Response> {
  const issued = await forward(request, uploads.POST as Handler, {
    method: "POST",
    path: "/api/v1/uploads",
  });

  if (!issued.ok) {
    return fromApi(issued);
  }

  const upload = (await issued.json()) as {
    apiKeyRequired?: boolean;
    uploadId: string;
    url: string;
  };

  if (!pdfBase64) {
    const auth = upload.apiKeyRequired
      ? ' -H "Authorization: Bearer $SIGNUDOC_API_KEY"'
      : "";

    return text({
      curl: `curl -fsS -X PUT${auth} -H "content-type: application/pdf" --data-binary @document.pdf "${upload.url}"`,
      maxBytes: MAX_UPLOAD_SIZE_BYTES,
      next: "Run the curl command with the local file, then call create_envelope with this uploadId.",
      uploadId: upload.uploadId,
    });
  }

  const body = Buffer.from(pdfBase64, "base64");

  if (body.byteLength > MAX_UPLOAD_SIZE_BYTES) {
    return text("The PDF is larger than the upload limit.", true);
  }

  const put = upload.apiKeyRequired
    ? await forward(request, uploadById.PUT as Handler, {
        body,
        contentType: "application/pdf",
        method: "PUT",
        params: { id: upload.uploadId },
        path: `${new URL(upload.url).pathname}${new URL(upload.url).search}`,
      })
    : await fetch(upload.url, {
        body,
        headers: { "content-type": "application/pdf" },
        method: "PUT",
      });

  if (!put.ok) {
    return upload.apiKeyRequired
      ? fromApi(put)
      : text(`The upload failed with ${String(put.status)}.`, true);
  }

  return text({ bytes: body.byteLength, uploadId: upload.uploadId });
}

async function pdfText(
  request: Request,
  args: Record<string, unknown>,
): Promise<ToolResult | Response> {
  let result: ToolResult | null = null;
  const response = await handleApi(
    request,
    "read",
    "mcp_pdf_text_failure",
    async ({ actor }) => {
      const key = pendingUploadKeyFor(actor.userId, str(args.uploadId));

      if (!key) {
        return apiError(404, "not_found", "Upload not found.");
      }

      const pdf = await readPendingUpload({
        key,
        storageService: createStorageService(),
        userId: actor.userId,
      });
      const page = typeof args.page === "number" ? args.page : undefined;
      const round = (value: number) => Math.round(value * 1000) / 1000;
      const box = (value: {
        height: number;
        width: number;
        x: number;
        y: number;
      }) => ({
        height: round(value.height),
        width: round(value.width),
        x: round(value.x),
        y: round(value.y),
      });

      if (str(args.search)) {
        const matches = await findPdfText(pdf, str(args.search), page);

        result = text({
          matches: matches.map((match) => ({
            page: match.page,
            ...box(match),
          })),
        });
      } else {
        const read = await extractPdfText(pdf);
        let budget = MAX_LINES_RETURNED;
        let truncated = read.truncated;
        const pages = read.pages
          .filter((entry) => page === undefined || entry.page === page)
          .map((entry) => {
            const lines = entry.lines.slice(0, Math.max(budget, 0));

            truncated ||= lines.length < entry.lines.length;
            budget -= lines.length;

            return {
              lines: lines.map((line) => ({ text: line.text, ...box(line) })),
              page: entry.page,
            };
          })
          .filter((entry) => entry.lines.length > 0);

        result = text({
          pages,
          ...(truncated
            ? {
                truncated:
                  "Not every line is listed: ask for one page, or search for the text.",
              }
            : {}),
        });
      }

      return apiJson({});
    },
  );

  return result ?? fromApi(response);
}
