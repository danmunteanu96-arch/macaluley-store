import { ConfirmSignUpCommand, ResendConfirmationCodeCommand } from "@aws-sdk/client-cognito-identity-provider";
import { runCognitoOperation } from "./cognito-operation";
import type { ConfirmationInput, ConfirmationPort } from "../confirmation/confirmation.contract";

interface ConfirmationClient {
  send(command: ConfirmSignUpCommand | ResendConfirmationCodeCommand): Promise<unknown>;
}

export class CognitoConfirmation implements ConfirmationPort {
  constructor(
    private readonly cognito: ConfirmationClient,
    private readonly clientId: () => Promise<string>,
  ) {}

  confirm({ email, code }: ConfirmationInput): Promise<void> {
    return runCognitoOperation("confirm", (ClientId) => this.cognito.send(new ConfirmSignUpCommand({
      ClientId,
      Username: email,
      ConfirmationCode: code,
      ForceAliasCreation: false,
    })), this.clientId);
  }

  resend(email: string): Promise<void> {
    return runCognitoOperation("resend", (ClientId) => this.cognito.send(
      new ResendConfirmationCodeCommand({ ClientId, Username: email }),
    ), this.clientId);
  }
}
