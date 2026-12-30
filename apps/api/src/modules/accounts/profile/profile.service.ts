import { ProfileIdentityRejected, ProfileUnavailable } from "../../../common/errors/accounts/profile.errors";
import type { CurrentCognitoUser, Profile, ProfileIdentity, ProfileRepository } from "./profile.contract";
import { provisionProfile } from "./provision-profile";

export class ProfileService {
  constructor(
    private readonly profiles: ProfileRepository,
    private readonly cognito: CurrentCognitoUser,
  ) {}

  async getOwnProfile({ sub, accessToken }: ProfileIdentity): Promise<Profile> {
    const saved = await this.profiles.get(sub);
    if (saved) return saved;

    // If the confirmation trigger failed after Cognito confirmed the account, repair on first read.
    const currentUser = await this.cognito.getCurrentUser(accessToken);
    if (currentUser.sub !== sub) throw new ProfileIdentityRejected();
    await provisionProfile(this.profiles, currentUser);

    // A concurrent write may have won. Always return the stored profile.
    const repaired = await this.profiles.get(sub);
    if (!repaired) throw new ProfileUnavailable();
    return repaired;
  }
}
