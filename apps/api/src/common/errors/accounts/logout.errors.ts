export type LogoutFailure = "rejected" | "rate_limited" | "unavailable";

export class LogoutError extends Error {
  constructor(readonly reason: LogoutFailure) {
    super(reason);
    this.name = "LogoutError";
  }
}
