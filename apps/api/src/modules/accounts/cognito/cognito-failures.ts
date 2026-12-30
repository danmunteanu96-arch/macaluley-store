import {
  AliasExistsException,
  CodeMismatchException,
  ExpiredCodeException,
  InvalidParameterException,
  InvalidPasswordException,
  LimitExceededException,
  NotAuthorizedException,
  TooManyFailedAttemptsException,
  TooManyRequestsException,
  UsernameExistsException,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { ConfirmationError } from "../../../common/errors/accounts/confirmation.errors";
import {
  RegistrationPasswordRejected,
  RegistrationRateLimited,
  RegistrationUnavailable,
} from "../../../common/errors/accounts/registration.errors";

export type CognitoOperation = "signUp" | "confirm" | "resend";

// No error means an expected no-op. The caller gets the same result as a successful request.
export function mapCognitoFailure(operation: CognitoOperation, error: unknown): Error | undefined {
  if (operation === "signUp") {
    if (error instanceof UsernameExistsException) return;
    if (error instanceof InvalidPasswordException) return new RegistrationPasswordRejected();
    if (error instanceof TooManyRequestsException) return new RegistrationRateLimited();
    // The email quota can fail after Cognito has already created the account.
    return new RegistrationUnavailable();
  }

  if (
    error instanceof TooManyRequestsException ||
    error instanceof TooManyFailedAttemptsException ||
    error instanceof LimitExceededException
  )
    return new ConfirmationError("rate_limited");

  if (operation === "resend") {
    if (
      error instanceof UserNotFoundException ||
      error instanceof NotAuthorizedException ||
      error instanceof InvalidParameterException
    )
      return;
  } else {
    if (error instanceof ExpiredCodeException) return new ConfirmationError("expired_code");
    if (
      error instanceof CodeMismatchException ||
      error instanceof UserNotFoundException ||
      error instanceof NotAuthorizedException ||
      error instanceof AliasExistsException
    )
      return new ConfirmationError("invalid_code");
  }

  return new ConfirmationError("unavailable");
}
