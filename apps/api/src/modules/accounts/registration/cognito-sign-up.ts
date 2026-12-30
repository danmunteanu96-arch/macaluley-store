import {
  InvalidPasswordException,
  SignUpCommand,
  TooManyRequestsException,
  UsernameExistsException,
  type CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import type { RegistrationInput, SignUpPort } from "./registration.contract";
import {
  AccountAlreadyExists,
  RegistrationPasswordRejected,
  RegistrationRateLimited,
  RegistrationUnavailable,
} from "./registration.errors";

export class CognitoSignUp implements SignUpPort {
  constructor(
    private readonly cognito: Pick<CognitoIdentityProviderClient, "send">,
    private readonly clientId: () => Promise<string>,
  ) {}

  async signUp({ email, name, password }: RegistrationInput): Promise<void> {
    try {
      const clientId = await this.clientId();
      await this.cognito.send(
        new SignUpCommand({
          ClientId: clientId,
          Username: email,
          Password: password,
          UserAttributes: [
            { Name: "email", Value: email },
            { Name: "name", Value: name },
          ],
        }),
      );
    } catch (error) {
      if (error instanceof UsernameExistsException) throw new AccountAlreadyExists();
      if (error instanceof InvalidPasswordException) throw new RegistrationPasswordRejected();
      if (error instanceof TooManyRequestsException) throw new RegistrationRateLimited();
      // Delivery quota errors may occur even after the account was created.
      throw new RegistrationUnavailable();
    }
  }
}
