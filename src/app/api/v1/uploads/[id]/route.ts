import { readBodyWithin } from "@/lib/api/body";
import { apiError, apiJson, bodyTooLarge } from "@/lib/api/http";
import { applyAccountLimit, handleApi } from "@/lib/api/route";
import { acceptSignedLink } from "@/lib/api/signed-link-auth";
import { checkLink } from "@/lib/api/signed-links";
import {
  appUploadSecret,
  checkAppUpload,
  pendingUploadKeyFor,
} from "@/lib/api/uploads";
import { createStorageService } from "@/lib/services/storage";
import { MAX_UPLOAD_SIZE_BYTES } from "@/lib/types/domain";

// Takes the PDF for an uploadId from POST /api/v1/uploads on installs whose
// storage is not Vercel Blob, at the signed URL it gave out. The file is
// checked when the envelope is made.
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  await acceptSignedLink(request);

  return handleApi(request, "write", "api_upload_failure", async (context) => {
    const { id } = await params;
    const key = pendingUploadKeyFor(context.actor.userId, id);
    const url = new URL(request.url);

    if (
      !key ||
      !(
        checkAppUpload(appUploadSecret(), id, url) ||
        checkLink(url) === context.actor.userId
      )
    ) {
      return apiError(
        404,
        "not_found",
        "Upload not found, or its URL has expired. Ask POST /api/v1/uploads for a new one.",
      );
    }

    const limited = await applyAccountLimit(context, {
      key: "api-upload",
      limit: 60,
      windowMs: 10 * 60 * 1000,
    });

    if (limited) {
      return limited;
    }

    const body = await readBodyWithin(request, MAX_UPLOAD_SIZE_BYTES);

    if (!body) {
      return bodyTooLarge();
    }

    if (new TextDecoder().decode(body.subarray(0, 5)) !== "%PDF-") {
      return apiError(400, "invalid_request", "The upload is not a PDF.");
    }

    await createStorageService().putObject({
      body,
      contentType: "application/pdf",
      keepExisting: true,
      key,
    });

    return apiJson({ bytes: body.byteLength, uploadId: id }, { status: 201 });
  });
}
