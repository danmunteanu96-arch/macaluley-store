import { UnauthorizedException } from "@nestjs/common";
import type { AuthenticatedIdentity } from "./access";

import type { ConfirmedProfile, ProfileRepository } from "../profile/profile.contract";

interface ProfileAccess extends Pick<ProfileRepository, "findBySub"> {
  readConfirmed(accessToken: string): Promise<ConfirmedProfile>;
  provision(profile: ConfirmedProfile): Promise<void>;
}

export class MeService {
  constructor(private readonly profiles: ProfileAccess) {}

  async read({ sub, role }: AuthenticatedIdentity, accessToken: string): Promise<ConfirmedProfile & { role: typeof role }> {
    let profile = await this.profiles.findBySub(sub);
    if (!profile) {
      const confirmed = await this.profiles.readConfirmed(accessToken);
      if (confirmed.sub !== sub) throw new UnauthorizedException();
      await this.profiles.provision(confirmed);
      profile = await this.profiles.findBySub(sub);
    }
    if (!profile || profile.sub !== sub) throw new Error("Own profile unavailable");
    return { sub, email: profile.email, name: profile.name, role };
  }
}
