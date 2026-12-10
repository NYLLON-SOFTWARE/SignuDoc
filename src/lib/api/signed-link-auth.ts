import { actAs } from "../auth/api-key.ts";
import { findApiUser } from "../auth/mcp-token.ts";
import { checkLink } from "./signed-links.ts";

// Requests with an Authorization header are left to the key check.
export async function acceptSignedLink(request: Request): Promise<void> {
  if (request.headers.has("authorization")) {
    return;
  }

  const userId = checkLink(new URL(request.url));
  const user = userId ? await findApiUser(userId) : null;

  if (user) {
    actAs(request, {
      apiKey: {
        id: `link:${user.userId}`,
        name: "Signed link",
        scope: "write",
      },
      user: { email: user.email, id: user.userId, name: user.userName },
    });
  }
}
