import {
  AliasExistsException,
  CodeDeliveryFailureException,
  CodeMismatchException,
  ExpiredCodeException,
  InvalidEmailRoleAccessPolicyException,
  InvalidParameterException,
  InvalidPasswordException,
  LimitExceededException,
  NotAuthorizedException,
  PasswordHistoryPolicyViolationException,
  RefreshTokenReuseException,
  TooManyFailedAttemptsException,
  TooManyRequestsException,
  UserNotConfirmedException,
  UsernameExistsException,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { ConfirmationError } from "../../../common/errors/accounts/confirmation.errors";
import { LoginError } from "../../../common/errors/accounts/login.errors";
import { LogoutError } from "../../../common/errors/accounts/logout.errors";
import { PasswordResetError } from "../../../common/errors/accounts/password-reset.errors";
import {
  RegistrationPasswordRejected,
  RegistrationRateLimited,
  RegistrationUnavailable,
} from "../../../common/errors/accounts/registration.errors";

import { SessionRefreshError } from "../../../common/errors/accounts/session-refresh.errors";

export type CognitoOperation = "signUp" | "confirm" | "resend" | "login" | "refresh" | "logout"
  | "requestPasswordReset" | "confirmPasswordReset";

// No error means an expected no-op. The caller gets the same result as a successful request.
export function mapCognitoFailure(operation: CognitoOperation, error: unknown): Error | undefined {
  if (operation === "requestPasswordReset") {
    // Account state and delivery failures must not change the public response.
    if (
      error instanceof UserNotFoundException || error instanceof UserNotConfirmedException ||
      error instanceof NotAuthorizedException || error instanceof InvalidParameterException ||
      error instanceof CodeDeliveryFailureException || error instanceof InvalidEmailRoleAccessPolicyException ||
      error instanceof LimitExceededException || error instanceof TooManyRequestsException
    ) return;
    return new PasswordResetError("unavailable");
  }

  if (operation === "confirmPasswordReset") {
    if (
      error instanceof CodeMismatchException || error instanceof ExpiredCodeException ||
      error instanceof UserNotFoundException || error instanceof UserNotConfirmedException ||
      error instanceof NotAuthorizedException || error instanceof InvalidParameterException
    ) return new PasswordResetError("invalid_code");
    if (error instanceof InvalidPasswordException || error instanceof PasswordHistoryPolicyViolationException) {
      return new PasswordResetError("password_rejected");
    }
    if (
      error instanceof TooManyRequestsException || error instanceof TooManyFailedAttemptsException ||
      error instanceof LimitExceededException
    ) return new PasswordResetError("rate_limited");
    return new PasswordResetError("unavailable");
  }

  if (operation === "logout") {
    if (error instanceof NotAuthorizedException || error instanceof UserNotFoundException) {
      return new LogoutError("rejected");
    }
    if (error instanceof TooManyRequestsException) return new LogoutError("rate_limited");
    return new LogoutError("unavailable");
  }

  if (operation === "refresh") {
    if (error instanceof NotAuthorizedException || error instanceof RefreshTokenReuseException) {
      return new SessionRefreshError("rejected");
    }
    if (error instanceof TooManyRequestsException) return new SessionRefreshError("rate_limited");
    return new SessionRefreshError("unavailable");
  }

  if (operation === "login") {
    if (error instanceof TooManyRequestsException) return new LoginError("rate_limited");
    if (
      error instanceof NotAuthorizedException ||
      error instanceof UserNotFoundException ||
      error instanceof UserNotConfirmedException
    ) return new LoginError("rejected");
    return new LoginError("unavailable");
  }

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
