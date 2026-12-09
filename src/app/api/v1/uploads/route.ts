import { apiJson } from "@/lib/api/http";
import { applyAccountLimit, handleApi } from "@/lib/api/route";
import { signLink } from "@/lib/api/signed-links";
import {
  appUploadSecret,
  issueApiUpload,
  issueAppUpload,
} from "@/lib/api/uploads";
import { OAUTH_PRINCIPAL_PREFIX } from "@/lib/auth/mcp-oauth";
import { supportsDirectUploads } from "@/lib/services/storage";
import { resolveAppUrl } from "@/lib/utils/env";

// A URL for uploading one PDF ahead of the create request: a signed one
// straight to Vercel Blob, or elsewhere PUT /api/v1/uploads/{id} on the app
// with the same API key.
export async function POST(request: Request) {
  return handleApi(request, "write", "api_upload_failure", async (context) => {
    // The PUT to the app is what is limited there; issuing its URL costs nothing.
    if (!supportsDirectUploads()) {
      const upload = issueAppUpload(
        resolveAppUrl() ?? new URL(request.url).origin,
        appUploadSecret(),
      );

      // OAuth clients have no key to send with the PUT.
      if (context.apiKey.id.startsWith(OAUTH_PRINCIPAL_PREFIX)) {
        const url = new URL(upload.url);

        url.search = "";

        return apiJson(
          {
            ...upload,
            apiKeyRequired: false,
            url: signLink(url, context.actor.userId).toString(),
          },
          { status: 201 },
        );
      }

      return apiJson(upload, { status: 201 });
    }

    const limited = await applyAccountLimit(context, {
      key: "api-upload",
      limit: 60,
      windowMs: 10 * 60 * 1000,
    });

    if (limited) {
      return limited;
    }

    return apiJson(await issueApiUpload(context.actor.userId), { status: 201 });
  });
}
