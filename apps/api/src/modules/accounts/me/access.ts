import { ForbiddenException, UnauthorizedException } from "@nestjs/common";

export type AuthenticatedIdentity = { role: "buyer" | "admin"; sub: string };
type Identity = AuthenticatedIdentity | { role: "guest" };

// Only pass claims from the API Gateway JWT authorizer, never from client headers.
export function accessIdentity(claims: Readonly<Record<string, unknown>> | undefined): Identity {
  const sub = claims?.sub;
  if (claims?.token_use !== "access" || typeof sub !== "string" || !sub || sub.trim() !== sub) {
    return { role: "guest" };
  }
  return { sub, role: hasAdminGroup(claims["cognito:groups"]) ? "admin" : "buyer" };
}

function hasAdminGroup(groups: unknown): boolean {
  if (Array.isArray(groups)) return groups.includes("admin");
  // API Gateway can stringify list claims; group names cannot contain whitespace.
  return (
    typeof groups === "string" &&
    groups.startsWith("[") &&
    groups.endsWith("]") &&
    groups.slice(1, -1).split(", ").includes("admin")
  );
}

export function requireIdentity(identity: Identity): AuthenticatedIdentity {
  if (identity.role === "guest") throw new UnauthorizedException();
  return identity;
}

export function authorizeAdmin(identity: Identity): void {
  if (requireIdentity(identity).role !== "admin") throw new ForbiddenException();
}
