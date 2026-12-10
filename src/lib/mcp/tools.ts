import { selectionRules } from "../field-choices.ts";
import { anchorPlacements } from "../services/pdf-text.ts";
import { dateFormats } from "../signing-date.ts";
import { fieldTypes, signatureMeanings } from "../types/domain.ts";

// The tools the MCP endpoint offers, as JSON Schema. Each maps onto an
// /api/v1 endpoint (see server.ts), so the API's rules and limits apply.

type JsonSchema = Record<string, unknown>;

export type ToolDefinition = {
  annotations?: Record<string, boolean | string>;
  description: string;
  inputSchema: JsonSchema;
  name: string;
};

const id = (what: string): JsonSchema => ({
  description: what,
  type: "string",
});

const sendOptions: JsonSchema = {
  description:
    "Send the envelope right away. Leave out to keep it as a draft that can be checked in the web app and sent with send_envelope.",
  properties: {
    delivery: {
      description:
        "email (default): SignuDoc emails each signer. embedded: your app shows the signing page.",
      enum: ["email", "embedded"],
    },
    expiresInDays: { type: "integer" },
    permittedUseConfirmed: {
      const: true,
      description:
        "Must be true: confirms this is an ordinary business agreement that may be signed electronically.",
    },
    reminderIntervalDays: { type: "integer" },
    signatureLevel: { enum: ["simple", "advanced", "qualified"] },
  },
  required: ["permittedUseConfirmed"],
  type: "object",
};

const signers: JsonSchema = {
  description:
    "Who signs, in signing order. Each has a ref that fields use to say whose they are.",
  items: {
    properties: {
      accessCode: {
        description: "A code the signer must type before the document opens.",
        type: "string",
      },
      email: { type: "string" },
      name: { type: "string" },
      ref: {
        description: "Your name for this signer, such as client or ceo.",
        type: "string",
      },
      requireEmailCode: { type: "boolean" },
      signatureMeaning: { enum: [...signatureMeanings] },
      step: {
        description:
          "Signing-order step; signers sharing a step sign at the same time. Give for all signers or none.",
        type: "integer",
      },
    },
    required: ["ref", "name", "email"],
    type: "object",
  },
  minItems: 1,
  type: "array",
};

const fields: JsonSchema = {
  description: [
    "Where each signer signs or fills in. Every signer needs at least one signature field.",
    "Sizes and positions are fractions of the page (0 to 1) from its top left corner.",
    "Typical sizes: signature 0.25 x 0.05, initials 0.08 x 0.04, date or name 0.18 x 0.03.",
    "Place a field either by anchor (preferred: SignuDoc finds the text in the PDF and puts the field next to it) or by page, x and y (use pdf_text to see where the text is).",
  ].join(" "),
  items: {
    properties: {
      anchor: {
        description:
          "Text in the PDF to place the field by, such as 'Signature:', 'Podpis', the signer's printed name, or a tag like {{sig:client}} written in white in the document. Case and spaces are ignored.",
        properties: {
          occurrence: {
            description: "Which match to use, counting from 1 (default 1).",
            type: "integer",
          },
          offsetX: {
            description:
              "Shift right (negative: left), as a fraction of the page width.",
            type: "number",
          },
          offsetY: {
            description:
              "Shift down (negative: up), as a fraction of the page height.",
            type: "number",
          },
          page: { description: "Search only this page.", type: "integer" },
          place: {
            description:
              "right (default): after the text, e.g. a 'Signature:' label. below: under it. above: over it, e.g. a printed name under the signature line. over: on top of it, e.g. a hidden tag.",
            enum: [...anchorPlacements],
          },
          text: { type: "string" },
        },
        required: ["text"],
        type: "object",
      },
      dateFormat: { enum: [...dateFormats] },
      groupId: {
        description: "Radio buttons or checkboxes that belong together.",
        type: "string",
      },
      height: { type: "number" },
      label: { type: "string" },
      options: {
        description: "The choices of a dropdown.",
        items: { type: "string" },
        type: "array",
      },
      page: { description: "Page number, from 1.", type: "integer" },
      required: { type: "boolean" },
      selectionCount: { type: "integer" },
      selectionRule: { enum: [...selectionRules] },
      signer: { description: "The signer's ref.", type: "string" },
      type: { enum: [...fieldTypes] },
      width: { type: "number" },
      x: { type: "number" },
      y: { type: "number" },
    },
    required: ["signer", "type", "width", "height"],
    type: "object",
  },
  minItems: 1,
  type: "array",
};

const idempotencyKey: JsonSchema = {
  description:
    "Any unique string. Retrying with the same key never makes a second envelope.",
  type: "string",
};

const readOnly = { readOnlyHint: true };

export const TOOLS: ToolDefinition[] = [
  {
    annotations: readOnly,
    description: "Which SignuDoc account and API key this connection acts as.",
    inputSchema: { properties: {}, type: "object" },
    name: "whoami",
  },
  {
    description: [
      "Upload a PDF so an envelope can be made from it. Returns an uploadId.",
      "Either pass the file as pdfBase64 (small files only), or call without it to get a URL and a curl command that uploads a local file;",
      "run that command (it needs the same API key) and use the uploadId it was issued with.",
    ].join(" "),
    inputSchema: {
      properties: {
        pdfBase64: {
          description: "The whole PDF, base64-encoded.",
          type: "string",
        },
      },
      type: "object",
    },
    name: "upload_pdf",
  },
  {
    annotations: readOnly,
    description:
      "The text of an uploaded PDF, line by line, with each line's page and box (x, y, width, height as fractions of the page from its top left). Use it to choose where fields go, or to check that an anchor text exists. With search, returns only the places that text appears.",
    inputSchema: {
      properties: {
        page: { description: "Only this page.", type: "integer" },
        search: {
          description: "Find this text (case and spaces ignored).",
          type: "string",
        },
        uploadId: { type: "string" },
      },
      required: ["uploadId"],
      type: "object",
    },
    name: "pdf_text",
  },
  {
    description:
      "Create an envelope from an uploaded PDF, with its signers and fields, and send it if send is given. The upload is used up.",
    inputSchema: {
      properties: {
        copyRecipients: {
          description: "People who get a copy of the signed document.",
          items: {
            properties: { email: { type: "string" }, name: { type: "string" } },
            required: ["name", "email"],
            type: "object",
          },
          type: "array",
        },
        fields,
        filename: { type: "string" },
        idempotencyKey,
        metadata: {
          description:
            "Your own data, returned with the envelope and its webhooks.",
          type: "object",
        },
        send: sendOptions,
        signers,
        title: { type: "string" },
        uploadId: { type: "string" },
      },
      required: ["uploadId", "title", "signers", "fields"],
      type: "object",
    },
    name: "create_envelope",
  },
  {
    description: "Send a draft envelope.",
    inputSchema: {
      properties: {
        ...(sendOptions.properties as object),
        id: id("Envelope id"),
        idempotencyKey,
      },
      required: ["id", "permittedUseConfirmed"],
      type: "object",
    },
    name: "send_envelope",
  },
  {
    annotations: readOnly,
    description: "Envelopes, newest first.",
    inputSchema: {
      properties: {
        cursor: {
          description: "nextCursor of the previous page.",
          type: "string",
        },
        limit: { type: "integer" },
        status: {
          description: "draft, sent, completed, declined or voided.",
          type: "string",
        },
      },
      type: "object",
    },
    name: "list_envelopes",
  },
  {
    annotations: readOnly,
    description: "One envelope, with its signers and where each one is.",
    inputSchema: {
      properties: { id: id("Envelope id") },
      required: ["id"],
      type: "object",
    },
    name: "get_envelope",
  },
  {
    annotations: readOnly,
    description: "An envelope's audit trail, oldest first.",
    inputSchema: {
      properties: { id: id("Envelope id") },
      required: ["id"],
      type: "object",
    },
    name: "envelope_events",
  },
  {
    description:
      "Email a reminder to each signer whose turn it is (at most once a day).",
    inputSchema: {
      properties: { id: id("Envelope id") },
      required: ["id"],
      type: "object",
    },
    name: "remind_signers",
  },
  {
    annotations: { destructiveHint: true },
    description: "Void a sent envelope so it can no longer be signed.",
    inputSchema: {
      properties: { id: id("Envelope id"), reason: { type: "string" } },
      required: ["id"],
      type: "object",
    },
    name: "void_envelope",
  },
  {
    annotations: { destructiveHint: true },
    description: "Delete a draft envelope.",
    inputSchema: {
      properties: { id: id("Envelope id") },
      required: ["id"],
      type: "object",
    },
    name: "delete_draft",
  },
  {
    annotations: readOnly,
    description: "Saved templates, with their roles in signing order.",
    inputSchema: { properties: {}, type: "object" },
    name: "list_templates",
  },
  {
    description:
      "Create an envelope from a saved template: the fields are already placed. One signer per role, in the template's order.",
    inputSchema: {
      properties: {
        idempotencyKey,
        metadata: { type: "object" },
        send: sendOptions,
        signers: {
          items: {
            properties: {
              email: { type: "string" },
              name: { type: "string" },
              signatureMeaning: { enum: [...signatureMeanings] },
            },
            required: ["name", "email"],
            type: "object",
          },
          type: "array",
        },
        templateId: { type: "string" },
        title: { type: "string" },
      },
      required: ["templateId", "title", "signers"],
      type: "object",
    },
    name: "create_from_template",
  },
  {
    annotations: readOnly,
    description:
      "Download the signed PDF (once completed) or the certificate of completion. A file over 3 MB comes back as a curl command instead.",
    inputSchema: {
      properties: {
        file: { enum: ["signed", "certificate"] },
        id: id("Envelope id"),
      },
      required: ["id", "file"],
      type: "object",
    },
    name: "download_file",
  },
];
