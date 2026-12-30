import {
  InvalidPasswordException,
  SignUpCommand,
  TooManyRequestsException,
  UsernameExistsException,
  type CognitoIdentityProviderClient,
} from "@aws-sdk/client-cognito-identity-provider";
import { GetParameterCommand, type SSMClient } from "@aws-sdk/client-ssm";
import type { RegistrationInput, SignUpPort } from "./registration.contract";
import {
  AccountAlreadyExists,
  RegistrationPasswordRejected,
  RegistrationRateLimited,
  RegistrationUnavailable,
} from "./registration.errors";

export class CognitoSignUp implements SignUpPort {
  private clientId?: Promise<string>;

  constructor(
    private readonly cognito: Pick<CognitoIdentityProviderClient, "send">,
    private readonly ssm: Pick<SSMClient, "send">,
    private readonly parameterName: string,
  ) {}

  private getClientId(): Promise<string> {
    // Share the lookup within a warm Lambda; clear failed reads so later requests can retry.
    return (this.clientId ??= this.ssm
      .send(new GetParameterCommand({ Name: this.parameterName }))
      .then(({ Parameter }) => {
        if (!Parameter?.Value) throw new Error("Cognito client configuration is missing");
        return Parameter.Value;
      })
      .catch(() => {
        this.clientId = undefined;
        throw new RegistrationUnavailable();
      }));
  }

  async signUp({ email, name, password }: RegistrationInput): Promise<void> {
    const clientId = await this.getClientId();
    try {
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
