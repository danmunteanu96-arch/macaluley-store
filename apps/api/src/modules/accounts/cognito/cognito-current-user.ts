import {
  GetUserCommand, NotAuthorizedException, UserNotFoundException, type GetUserCommandOutput,
} from "@aws-sdk/client-cognito-identity-provider";
import { confirmedProfile } from "../profile/confirmed-profile";
import { ProfileIdentityRejected, ProfileUnavailable } from "../../../common/errors/accounts/profile.errors";
import type { CurrentCognitoUser } from "../profile/profile.contract";

interface GetUserClient {
  send(command: GetUserCommand): Promise<GetUserCommandOutput>;
}

export class CognitoCurrentUser implements CurrentCognitoUser {
  constructor(private readonly cognito: GetUserClient) {}

  async getCurrentUser(accessToken: string) {
    try {
      const { UserAttributes } = await this.cognito.send(new GetUserCommand({ AccessToken: accessToken }));
      const attributes = new Map((UserAttributes ?? []).map(({ Name, Value }) => [Name, Value]));
      return confirmedProfile(attributes.get("sub"), attributes.get("name"));
    } catch (error) {
      if (error instanceof NotAuthorizedException || error instanceof UserNotFoundException) {
        throw new ProfileIdentityRejected();
      }
      throw new ProfileUnavailable();
    }
  }
}
