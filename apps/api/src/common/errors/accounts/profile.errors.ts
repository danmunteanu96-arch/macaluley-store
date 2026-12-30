export class ProfileIdentityRejected extends Error {
  constructor() {
    super("The profile identity could not be verified.");
    this.name = "ProfileIdentityRejected";
  }
}

export class ProfileUnavailable extends Error {
  constructor() {
    super("The profile is temporarily unavailable.");
    this.name = "ProfileUnavailable";
  }
}
