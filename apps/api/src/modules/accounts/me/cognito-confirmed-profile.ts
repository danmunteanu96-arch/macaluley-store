import { GetUserCommand, NotAuthorizedException, UserNotFoundException, type GetUserCommandOutput } from "@aws-sdk/client-cognito-identity-provider";
import { UnauthorizedException } from "@nestjs/common";
import type { ConfirmedProfile } from "../profile/profile.contract";

interface CognitoUserReader {
  send(command: GetUserCommand): Promise<GetUserCommandOutput>;
}

export async function readCognitoConfirmedProfile(client: CognitoUserReader, accessToken: string): Promise<ConfirmedProfile> {
  let result: GetUserCommandOutput;
  try {
    result = await client.send(new GetUserCommand({ AccessToken: accessToken }));
  } catch (error) {
    if (error instanceof NotAuthorizedException || error instanceof UserNotFoundException) throw new UnauthorizedException();
    throw error;
  }
  const attributes = new Map(result.UserAttributes?.map(({ Name, Value }) => [Name, Value]));
  const sub = attributes.get("sub")?.trim();
  const email = attributes.get("email")?.trim();
  const name = attributes.get("name")?.trim();
  if (!sub || !email || !name || attributes.get("email_verified") !== "true") throw new UnauthorizedException();
  return { sub, email, name };
}
