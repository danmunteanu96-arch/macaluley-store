export type SessionRefreshFailure = "rejected" | "rate_limited" | "unavailable";

export class SessionRefreshError extends Error {
  constructor(readonly reason: SessionRefreshFailure) {
    super(reason);
    this.name = "SessionRefreshError";
  }
}
