export type PasswordResetFailure = "invalid_code" | "password_rejected" | "rate_limited" | "unavailable";

export class PasswordResetError extends Error {
  constructor(readonly reason: PasswordResetFailure) {
    super(reason);
    this.name = "PasswordResetError";
  }
}
