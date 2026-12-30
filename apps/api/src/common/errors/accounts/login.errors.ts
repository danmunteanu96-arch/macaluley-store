export type LoginFailure = "rejected" | "rate_limited" | "unavailable";

export class LoginError extends Error {
  constructor(readonly reason: LoginFailure) {
    super(reason);
    this.name = "LoginError";
  }
}
