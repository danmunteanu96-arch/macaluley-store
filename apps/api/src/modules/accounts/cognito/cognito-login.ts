import { InitiateAuthCommand, type InitiateAuthCommandOutput } from "@aws-sdk/client-cognito-identity-provider";
import { LoginError } from "../../../common/errors/accounts/login.errors";
import type { LoginInput, LoginPort, LoginTokens } from "../login/login.contract";
import { runCognitoRequest } from "./cognito-operation";

interface LoginClient {
  send(command: InitiateAuthCommand): Promise<InitiateAuthCommandOutput>;
}

export class CognitoLogin implements LoginPort {
  constructor(
    private readonly cognito: LoginClient,
    private readonly readClientId: () => Promise<string>,
  ) {}

  async login({ email, password }: LoginInput): Promise<LoginTokens> {
    const response = await runCognitoRequest(
      "login",
      (clientId) =>
        this.cognito.send(
          new InitiateAuthCommand({
            ClientId: clientId,
            AuthFlow: "USER_PASSWORD_AUTH",
            AuthParameters: { USERNAME: email.toLowerCase(), PASSWORD: password },
          }),
        ),
      this.readClientId,
    );

    const { AccessToken, IdToken, RefreshToken } = response?.AuthenticationResult ?? {};
    if (!AccessToken || !IdToken || !RefreshToken) throw new LoginError("unavailable");
    return { accessToken: AccessToken, idToken: IdToken, refreshToken: RefreshToken };
  }
}
