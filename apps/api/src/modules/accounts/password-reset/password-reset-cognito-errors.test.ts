import {
  CodeDeliveryFailureException,
  CodeMismatchException,
  ExpiredCodeException,
  InvalidParameterException,
  InvalidPasswordException,
  LimitExceededException,
  TooManyRequestsException,
  UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { expect, test } from "vitest";
import { mapCognitoFailure } from "../cognito/cognito-failures";

const response = { $metadata: {}, message: "private provider detail" };

test.each([UserNotFoundException, InvalidParameterException, CodeDeliveryFailureException, LimitExceededException, TooManyRequestsException])(
  "keeps reset requests neutral when Cognito returns %s",
  (Failure) => {
    expect(mapCognitoFailure("requestPasswordReset", new Failure(response))).toBeUndefined();
  },
);

test.each([CodeMismatchException, ExpiredCodeException, UserNotFoundException])(
  "does not distinguish unusable reset codes or missing users",
  (Failure) => {
    expect(mapCognitoFailure("confirmPasswordReset", new Failure(response))).toMatchObject({
      reason: "invalid_code", message: "invalid_code",
    });
  },
);

test("does not report acceptance when the provider is unavailable or rejects the new password", () => {
  expect(mapCognitoFailure("requestPasswordReset", new Error("network failure"))).toMatchObject({ reason: "unavailable" });
  expect(mapCognitoFailure("confirmPasswordReset", new InvalidPasswordException(response))).toMatchObject({
    reason: "password_rejected",
  });
});
