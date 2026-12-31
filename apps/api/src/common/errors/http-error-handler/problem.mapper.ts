import { HttpException } from "@nestjs/common";
import { ConfirmationError, type ConfirmationFailure } from "../accounts/confirmation.errors";
import { LoginError, type LoginFailure } from "../accounts/login.errors";
import { LogoutError, type LogoutFailure } from "../accounts/logout.errors";
import { PasswordResetError, type PasswordResetFailure } from "../accounts/password-reset.errors";
import {
  RegistrationPasswordRejected,
  RegistrationRateLimited,
  RegistrationUnavailable,
} from "../accounts/registration.errors";
import { SessionRefreshError, type SessionRefreshFailure } from "../accounts/session-refresh.errors";

type ProblemDetails = { status: number; code: string; title: string };

const titles: Record<number, readonly [string, string]> = {
  400: ["INVALID_REQUEST", "Invalid request"],
  401: ["UNAUTHORIZED", "Authentication required"],
  403: ["FORBIDDEN", "Forbidden"],
  404: ["NOT_FOUND", "Not found"],
  413: ["PAYLOAD_TOO_LARGE", "Payload too large"],
  429: ["RATE_LIMITED", "Too many requests"],
  500: ["INTERNAL_ERROR", "Internal server error"],
  503: ["SERVICE_UNAVAILABLE", "Registration temporarily unavailable"],
};

const confirmationProblems = {
  invalid_code: { status: 400, code: "INVALID_CONFIRMATION_CODE", title: "Invalid confirmation code" },
  expired_code: { status: 400, code: "EXPIRED_CONFIRMATION_CODE", title: "Confirmation code expired" },
  rate_limited: { status: 429, code: "RATE_LIMITED", title: "Too many requests" },
  unavailable: { status: 503, code: "SERVICE_UNAVAILABLE", title: "Account confirmation temporarily unavailable" },
} satisfies Record<ConfirmationFailure, ProblemDetails>;

const loginProblems = {
  rejected: { status: 401, code: "LOGIN_REJECTED", title: "Sign-in failed" },
  rate_limited: { status: 429, code: "RATE_LIMITED", title: "Too many requests" },
  unavailable: { status: 503, code: "SERVICE_UNAVAILABLE", title: "Sign-in temporarily unavailable" },
} satisfies Record<LoginFailure, ProblemDetails>;

const sessionRefreshProblems = {
  rejected: { status: 401, code: "SESSION_REFRESH_REJECTED", title: "Session renewal failed" },
  rate_limited: { status: 429, code: "RATE_LIMITED", title: "Too many requests" },
  unavailable: { status: 503, code: "SERVICE_UNAVAILABLE", title: "Session renewal temporarily unavailable" },
} satisfies Record<SessionRefreshFailure, ProblemDetails>;

const logoutProblems = {
  rejected: { status: 401, code: "LOGOUT_REJECTED", title: "Sign-out failed" },
  rate_limited: { status: 429, code: "RATE_LIMITED", title: "Too many requests" },
  unavailable: { status: 503, code: "SERVICE_UNAVAILABLE", title: "Sign-out temporarily unavailable" },
} satisfies Record<LogoutFailure, ProblemDetails>;

const passwordResetProblems = {
  invalid_code: { status: 400, code: "INVALID_PASSWORD_RESET_CODE", title: "Invalid or expired reset code" },
  password_rejected: { status: 400, code: "PASSWORD_REJECTED", title: "New password rejected" },
  rate_limited: { status: 429, code: "RATE_LIMITED", title: "Too many requests" },
  unavailable: { status: 503, code: "SERVICE_UNAVAILABLE", title: "Password reset temporarily unavailable" },
} satisfies Record<PasswordResetFailure, ProblemDetails>;

export function describeProblem(error: unknown): ProblemDetails {
  if (error instanceof PasswordResetError) return passwordResetProblems[error.reason];
  if (error instanceof LogoutError) return logoutProblems[error.reason];
  if (error instanceof SessionRefreshError) return sessionRefreshProblems[error.reason];
  if (error instanceof LoginError) return loginProblems[error.reason];
  if (error instanceof ConfirmationError) return confirmationProblems[error.reason];
  if (error instanceof RegistrationPasswordRejected) return problemForStatus(400);
  if (error instanceof RegistrationRateLimited) return problemForStatus(429);
  if (error instanceof RegistrationUnavailable) return problemForStatus(503);
  return problemForStatus(error instanceof HttpException ? error.getStatus() : 500);
}

function problemForStatus(status: number): ProblemDetails {
  const [code, title] = titles[status] ?? titles[500];
  return { status, code, title };
}
