import assert from "node:assert/strict";
import { test } from "node:test";
import * as errors from "./registration.errors";

test("registration errors have clear names and fixed messages", () => {
  const messages = {
    AccountAlreadyExists: "An account already exists.",
    RegistrationPasswordRejected: "The password does not meet the registration policy.",
    RegistrationRateLimited: "Too many registration requests.",
    RegistrationUnavailable: "Registration is temporarily unavailable.",
  } satisfies Record<keyof typeof errors, string>;
  for (const name of Object.keys(messages) as Array<keyof typeof errors>) {
    const error = new errors[name]();
    const message = messages[name];
    assert.ok(error instanceof Error);
    assert.equal(error.name, name);
    assert.equal(error.message, message);
  }
});
