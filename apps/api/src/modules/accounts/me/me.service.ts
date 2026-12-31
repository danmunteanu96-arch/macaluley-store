import { UnauthorizedException } from "@nestjs/common";
import type { AuthenticatedIdentity } from "./access";

interface OwnProfile {
  sub: string;
  email: string;
  name: string;
}

interface ProfileAccess {
  findBySub(sub: string): Promise<OwnProfile | undefined>;
  readConfirmed(accessToken: string): Promise<OwnProfile>;
  provision(profile: OwnProfile): Promise<void>;
}

export class MeService {
  constructor(private readonly profiles: ProfileAccess) {}

  async read({ sub, role }: AuthenticatedIdentity, accessToken: string): Promise<OwnProfile & { role: typeof role }> {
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
