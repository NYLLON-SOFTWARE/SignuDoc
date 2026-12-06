# Agreement folders

Administrators can create folders and manage their membership under **Settings → Organization → Folders**. Folder members can open sent envelopes, view their audit trail and download their files. The sender can edit a draft or act on an envelope while they have access to its folder. Administrators can open any sent envelope. Recipient signing and download links use their own permissions.

Install administrators can promote folder members to folder admin in Settings. Folder admins can add verified accounts already in a folder, remove regular members from folders they manage, and move envelopes between folders they manage. They can also move their own unfiled envelopes to those folders. Install administrators retain control over folder creation, renaming, deletion and folder admin roles. Folder admin grants and revocations are recorded in the system audit trail.

To invite someone who has yet to sign in or does not yet belong to a folder, enter their email address in the folder’s member form and choose **Send invitation**. Ask them to sign in or create an account with that address, then reopen the email link and accept the invitation within seven days. The site's sign-up and sign-in policies still apply. Install administrators and folder admins can resend or revoke an invitation to a folder they manage until it is accepted. When a folder admin loses their role, their pending invitations to that folder are revoked. Sending requires a configured [email service](self-hosting.md#set-the-site-up).

Open a folder on the dashboard and choose **New envelope** to start there. Upload a PDF or use one of your existing templates. A copy stays in its original folder. Use an unfiled source to save a personal template.

Administrators can file a sent envelope or their own draft from its detail page. A move changes which folder members can open it and is recorded in the site audit trail. Move envelopes elsewhere before deleting a nonempty folder. Before removing a member, have them finish any drafts they still need.

The migration creates no folders and moves no envelopes. Unfiled envelopes continue to follow [Teams](teams.md) sharing. A folder's membership never grants access to other folders or to unfiled envelopes. A filed envelope is visible to members of its folder, and existing Teams membership gives no extra access to it.

Apply the folder admin schema migration before serving the new application version. Existing memberships default to the member role. Once a folder contains envelopes, keep folder-aware authorization in any replacement release. Earlier releases do not enforce the folder boundary.
