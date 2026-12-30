import {
  ConfirmForgotPasswordCommand,
  ConfirmSignUpCommand,
  ForgotPasswordCommand,
  GetTokensFromRefreshTokenCommand,
  GlobalSignOutCommand,
  InitiateAuthCommand,
  ResendConfirmationCodeCommand,
  SignUpCommand,
  type CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import { LoginError } from "../../../common/errors/accounts/login.errors";
import { SessionRefreshError } from "../../../common/errors/accounts/session-refresh.errors";
import type { ConfirmationInput, ConfirmationPort } from "../confirmation/confirmation.contract";
import type { LoginInput, LoginPort, LoginTokens } from "../login/login.contract";
import type { LogoutPort } from "../logout/logout.contract";
import type { PasswordResetInput, PasswordResetPort } from "../password-reset/password-reset.contract";
import type { RegistrationInput, SignUpPort } from "../registration/registration.contract";
import type { RefreshedTokens, SessionRefreshPort } from "../session-refresh/session-refresh.contract";
import { runCognitoOperation, runCognitoRequest } from "./cognito-operation";

export class CognitoAccountsService implements SignUpPort, ConfirmationPort, LoginPort, SessionRefreshPort, LogoutPort, PasswordResetPort {
  constructor(
    private readonly cognito: Pick<CognitoIdentityProviderClient, "send">,
    private readonly readClientId: () => Promise<string>,
  ) {}

  signUp({ email, name, password }: RegistrationInput): Promise<void> {
    return runCognitoOperation(
      "signUp",
      (ClientId) =>
        this.cognito.send(
          new SignUpCommand({
            ClientId,
            Username: email,
            Password: password,
            UserAttributes: [
              { Name: "email", Value: email },
              { Name: "name", Value: name },
            ],
          }),
        ),
      this.readClientId,
    );
  }

  confirm({ email, code }: ConfirmationInput): Promise<void> {
    return runCognitoOperation(
      "confirm",
      (ClientId) =>
        this.cognito.send(
          new ConfirmSignUpCommand({
            ClientId,
            Username: email,
            ConfirmationCode: code,
            ForceAliasCreation: false,
          }),
        ),
      this.readClientId,
    );
  }

  resend(email: string): Promise<void> {
    return runCognitoOperation(
      "resend",
      (ClientId) => this.cognito.send(new ResendConfirmationCodeCommand({ ClientId, Username: email })),
      this.readClientId,
    );
  }

  async login({ email, password }: LoginInput): Promise<LoginTokens> {
    const response = await runCognitoRequest(
      "login",
      async () =>
        this.cognito.send(
          new InitiateAuthCommand({
            ClientId: await this.readClientId(),
            AuthFlow: "USER_PASSWORD_AUTH",
            AuthParameters: { USERNAME: email.toLowerCase(), PASSWORD: password },
          }),
        ),
    );

    const { AccessToken, IdToken, RefreshToken } = response?.AuthenticationResult ?? {};
    if (!AccessToken || !IdToken || !RefreshToken) throw new LoginError("unavailable");
    return { accessToken: AccessToken, idToken: IdToken, refreshToken: RefreshToken };
  }

  async refresh(refreshToken: string): Promise<RefreshedTokens> {
    const response = await runCognitoRequest(
      "refresh",
      async () => this.cognito.send(new GetTokensFromRefreshTokenCommand({
        ClientId: await this.readClientId(),
        RefreshToken: refreshToken,
      })),
    );

    const { AccessToken, IdToken } = response?.AuthenticationResult ?? {};
    if (!AccessToken || !IdToken) throw new SessionRefreshError("unavailable");
    return { accessToken: AccessToken, idToken: IdToken };
  }

  requestPasswordReset(email: string): Promise<void> {
    return runCognitoOperation(
      "requestPasswordReset",
      (ClientId) => this.cognito.send(new ForgotPasswordCommand({ ClientId, Username: email.toLowerCase() })),
      this.readClientId,
    );
  }

  confirmPasswordReset({ email, code, password }: PasswordResetInput): Promise<void> {
    return runCognitoOperation(
      "confirmPasswordReset",
      (ClientId) => this.cognito.send(new ConfirmForgotPasswordCommand({
        ClientId, Username: email.toLowerCase(), ConfirmationCode: code, Password: password,
      })),
      this.readClientId,
    );
  }

  async logout(accessToken: string): Promise<void> {
    await runCognitoRequest("logout", () => this.cognito.send(new GlobalSignOutCommand({ AccessToken: accessToken })));
  }
}
