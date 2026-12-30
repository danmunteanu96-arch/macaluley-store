const messages = {
  invalid_code: "Invalid confirmation code.",
  expired_code: "The confirmation code has expired.",
  rate_limited: "Too many confirmation requests.",
  unavailable: "Account confirmation is temporarily unavailable.",
  resend_not_available: "A new code cannot be sent for this account.",
} as const;

export type ConfirmationFailure = keyof typeof messages;

export class ConfirmationError extends Error {
  constructor(readonly reason: ConfirmationFailure) {
    super(messages[reason]);
    this.name = "ConfirmationError";
  }
}
