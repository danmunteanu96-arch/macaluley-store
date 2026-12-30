import { SignUpCommand, type CognitoIdentityProviderClient } from "@aws-sdk/client-cognito-identity-provider";
import { runCognitoOperation } from "./cognito-operation";
import type { RegistrationInput, SignUpPort } from "../registration/registration.contract";

export class CognitoSignUp implements SignUpPort {
  constructor(
    private readonly cognito: Pick<CognitoIdentityProviderClient, "send">,
    private readonly clientId: () => Promise<string>,
  ) {}

  signUp({ email, name, password }: RegistrationInput): Promise<void> {
    return runCognitoOperation("signUp", (ClientId) => this.cognito.send(new SignUpCommand({
      ClientId,
      Username: email,
      Password: password,
      UserAttributes: [
        { Name: "email", Value: email },
        { Name: "name", Value: name },
      ],
    })), this.clientId);
  }
}
