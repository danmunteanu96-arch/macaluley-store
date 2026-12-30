import {
  AliasExistsException,
  CodeMismatchException,
  ConfirmSignUpCommand,
  ExpiredCodeException,
  InvalidParameterException,
  LimitExceededException,
  NotAuthorizedException,
  ResendConfirmationCodeCommand,
  TooManyFailedAttemptsException,
  TooManyRequestsException,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import type { ConfirmationInput, ConfirmationPort } from "./confirmation.contract";
import { ConfirmationError, type ConfirmationFailure } from "./confirmation.errors";

interface ConfirmationClient {
  send(command: ConfirmSignUpCommand | ResendConfirmationCodeCommand): Promise<unknown>;
}

export class CognitoConfirmation implements ConfirmationPort {
  constructor(
    private readonly cognito: ConfirmationClient,
    private readonly clientId: () => Promise<string>,
  ) {}

  confirm({ email, code }: ConfirmationInput): Promise<void> {
    return this.send(
      (ClientId) =>
        new ConfirmSignUpCommand({
          ClientId,
          Username: email,
          ConfirmationCode: code,
          ForceAliasCreation: false,
        }),
      (error) => {
        if (error instanceof ExpiredCodeException) return "expired_code";
        if (
          error instanceof CodeMismatchException ||
          error instanceof UserNotFoundException ||
          error instanceof NotAuthorizedException ||
          error instanceof AliasExistsException
        )
          return "invalid_code";
        return "unavailable";
      },
    );
  }

  resend(email: string): Promise<void> {
    return this.send(
      (ClientId) => new ResendConfirmationCodeCommand({ ClientId, Username: email }),
      (error) => {
        if (
          error instanceof UserNotFoundException ||
          error instanceof NotAuthorizedException ||
          error instanceof InvalidParameterException
        )
          return "resend_not_available";
        return "unavailable";
      },
    );
  }

  private async send(
    command: (clientId: string) => ConfirmSignUpCommand | ResendConfirmationCodeCommand,
    classify: (error: unknown) => ConfirmationFailure,
  ): Promise<void> {
    const clientId = await this.clientId().catch(() => {
      throw new ConfirmationError("unavailable");
    });
    try {
      await this.cognito.send(command(clientId));
    } catch (error) {
      if (
        error instanceof TooManyRequestsException ||
        error instanceof TooManyFailedAttemptsException ||
        error instanceof LimitExceededException
      )
        throw new ConfirmationError("rate_limited");
      throw new ConfirmationError(classify(error));
    }
  }
}
