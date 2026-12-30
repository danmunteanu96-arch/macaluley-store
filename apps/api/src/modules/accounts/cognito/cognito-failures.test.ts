import {
  AliasExistsException,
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
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { expect, test } from "vitest";
import { mapCognitoFailure, type CognitoOperation } from "./cognito-failures";

const details = { $metadata: {}, message: "private provider details" };
const unavailable = new Error("private network failure");
const wrongToken = new NotAuthorizedException(details);
const missingUser = new UserNotFoundException(details);
const unconfirmed = new UserNotConfirmedException(details);
const invalidInput = new InvalidParameterException(details);
const throttled = new TooManyRequestsException(details);
const tooManyAttempts = new TooManyFailedAttemptsException(details);
const limit = new LimitExceededException(details);

test.each([
  unconfirmed, wrongToken, new InvalidEmailRoleAccessPolicyException(details),
])("keeps reset requests neutral for $name", (error) => {
  expect(mapCognitoFailure("requestPasswordReset", error)).toBeUndefined();
});

const cases: [CognitoOperation, Error, string, string?][] = [
  ...[unconfirmed, wrongToken, invalidInput].map((error): [CognitoOperation, Error, string] =>
    ["confirmPasswordReset", error, "invalid_code"]),
  ["confirmPasswordReset", new PasswordHistoryPolicyViolationException(details), "password_rejected"],
  ...[throttled, tooManyAttempts, limit].map((error): [CognitoOperation, Error, string] =>
    ["confirmPasswordReset", error, "rate_limited"]),
  ["confirmPasswordReset", unavailable, "unavailable"],
  ["logout", missingUser, "rejected"],
  ["logout", throttled, "rate_limited"],
  ["logout", unavailable, "unavailable"],
  ["refresh", new RefreshTokenReuseException(details), "rejected"],
  ["refresh", throttled, "rate_limited"],
  ["refresh", unavailable, "unavailable"],
  ["login", unavailable, "unavailable"],
  ["signUp", new InvalidPasswordException(details), "RegistrationPasswordRejected", "name"],
  ["signUp", throttled, "RegistrationRateLimited", "name"],
  ["signUp", unavailable, "RegistrationUnavailable", "name"],
  ["confirm", new AliasExistsException(details), "invalid_code"],
];

test.each(cases)("%s maps %s to %s", (operation, error, expected, property = "reason") => {
  const mapped = mapCognitoFailure(operation, error);
  expect(mapped).toMatchObject({ [property]: expected });
  expect(mapped?.message).not.toContain("private");
});
