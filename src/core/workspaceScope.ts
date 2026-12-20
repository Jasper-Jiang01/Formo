// Keep a tab on one storage namespace for its entire lifetime. An outstanding
// async save must never follow a sign-in event into another user's database.
export function storedWorkspaceOwner(): string {
  if (typeof window === "undefined") return "";
  try {
    const session = JSON.parse(window.localStorage.getItem("altera_auth_session_v1") ?? "null");
    return session?.accessToken && typeof session.user?.id === "string" &&
      Number.isFinite(session.expiresAt) && session.expiresAt > Date.now() ? session.user.id : "";
  } catch {
    return "";
  }
}

export const workspaceOwner = storedWorkspaceOwner();

export function workspaceKey(base: string, owner = workspaceOwner) {
  // Guest projects from earlier versions remain available in local mode.
  return owner ? base + ":account:" + encodeURIComponent(owner) : base;
}
