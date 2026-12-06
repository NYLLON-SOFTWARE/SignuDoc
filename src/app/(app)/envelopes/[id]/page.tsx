import {
  EnvelopeDetailShell,
  type EnvelopeDeletionNotice,
} from "@/components/envelopes/envelope-detail-shell";
import { getAuthSession } from "@/lib/auth/server";
import { getDb } from "@/lib/db/connection";
import {
  formatEnvelopeOwner,
  resolveEnvelopeViewerAccess,
} from "@/lib/envelope-access";
import { getScheduledEnvelopeDeletion } from "@/lib/envelope-deletion";
import { getEnvelopeDetailDataForUser } from "@/lib/envelopes";
import { listAdministeredFolders, listFoldersForUser } from "@/lib/teams";

type EnvelopeDetailPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function EnvelopeDetailPage({
  params,
}: EnvelopeDetailPageProps) {
  const { id } = await params;

  let detailRecord: Awaited<ReturnType<typeof getEnvelopeDetailDataForUser>> =
    null;
  let initialState: "error" | "not-found" | undefined;
  let canDeleteFinished = false;
  let ownerLabel: string | undefined;
  let folder: { id: string; name: string } | undefined;
  let destinationFolders: { id: string; name: string }[] = [];
  let scheduledDeletion: EnvelopeDeletionNotice | undefined;

  try {
    const session = await getAuthSession();
    // A sent agreement can also be read by folder members or administrators.
    const access = session
      ? await resolveEnvelopeViewerAccess(session.user.id, id, getDb())
      : null;

    detailRecord = access
      ? await getEnvelopeDetailDataForUser(access.ownerUserId, id, getDb())
      : null;
    initialState = detailRecord ? undefined : "not-found";
    ownerLabel =
      access && !access.viewerIsOwner ? formatEnvelopeOwner(access) : undefined;
    canDeleteFinished = detailRecord !== null && access?.viewerIsAdmin === true;

    if (session && access) {
      const folders =
        access.folderId || access.viewerIsAdmin
          ? await listFoldersForUser(session.user.id, getDb())
          : [];
      folder = folders.find(({ id: folderId }) => folderId === access.folderId);

      // An administrator files anything they can open, anywhere. A folder
      // admin moves an agreement between the folders they are an admin of,
      // and files their own unfiled one into those. The move is checked
      // again when it is made; this only decides what to offer.
      const administered = access.viewerIsAdmin
        ? folders
        : await listAdministeredFolders(session.user.id, getDb());
      const canMove =
        access.viewerIsAdmin ||
        (access.folderId
          ? administered.some(
              ({ id: folderId }) => folderId === access.folderId,
            )
          : access.viewerIsOwner);

      if (canMove) {
        destinationFolders = administered.filter(
          ({ id: folderId }) => folderId !== access.folderId,
        );
      }
    }

    const scheduled = detailRecord
      ? await getScheduledEnvelopeDeletion(id, getDb())
      : null;

    scheduledDeletion = scheduled
      ? {
          deleteAfter: scheduled.deleteAfter,
          // Why is for administrators; the sender is told who asked.
          reason: canDeleteFinished ? scheduled.reason : null,
          requestedByEmail: scheduled.requestedByEmail,
        }
      : undefined;
  } catch {
    initialState = "error";
  }

  return (
    <EnvelopeDetailShell
      canDeleteFinished={canDeleteFinished}
      destinationFolders={destinationFolders}
      envelopeId={id}
      folder={folder}
      initialState={initialState}
      key={id}
      ownerLabel={ownerLabel}
      ownerListView={canDeleteFinished ? "all" : "team"}
      record={detailRecord ?? undefined}
      scheduledDeletion={scheduledDeletion}
    />
  );
}
