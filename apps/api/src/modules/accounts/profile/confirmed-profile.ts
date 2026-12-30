import type { Profile } from "./profile.contract";
import { ProfileUnavailable } from "../../../common/errors/accounts/profile.errors";

export function confirmedProfile(sub: string | undefined, name: string | undefined): Profile {
  const displayName = name?.trim();
  if (!sub || !displayName) throw new ProfileUnavailable();
  return { sub, name: displayName };
}
