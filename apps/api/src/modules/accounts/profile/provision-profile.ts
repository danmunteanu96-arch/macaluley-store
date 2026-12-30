import { confirmedProfile } from "./confirmed-profile";
import type { Profile, ProfileWriter } from "./profile.contract";

export async function provisionProfile(profiles: ProfileWriter, { sub, name }: Partial<Profile>): Promise<void> {
  await profiles.putIfAbsent(confirmedProfile(sub, name));
}
