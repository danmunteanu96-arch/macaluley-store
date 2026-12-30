
export class RegistrationPasswordRejected extends Error {
  constructor() {
    super("The password does not meet the registration policy.");
    this.name = "RegistrationPasswordRejected";
  }
}

export class RegistrationRateLimited extends Error {
  constructor() {
    super("Too many registration requests.");
    this.name = "RegistrationRateLimited";
  }
}

export class RegistrationUnavailable extends Error {
  constructor() {
    super("Registration is temporarily unavailable.");
    this.name = "RegistrationUnavailable";
  }
}
