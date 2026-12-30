import type { PostConfirmationTriggerEvent } from "aws-lambda";
import { expect, test, vi } from "vitest";
import { saveProfileAfterSignUpConfirmation } from "./save-profile-after-sign-up-confirmation";

const event: PostConfirmationTriggerEvent = {
  version: "1", region: "eu-west-1", userPoolId: "test-pool", userName: "not-the-key",
  callerContext: { awsSdkVersion: "test", clientId: "test-client" },
  triggerSource: "PostConfirmation_ConfirmSignUp",
  request: { userAttributes: { sub: "buyer-1", name: "  Ana  ", email: "private@example.test" } },
  response: {},
};

test("writes only sub and name and returns the original confirmation event", async () => {
  const putIfAbsent = vi.fn();
  await expect(saveProfileAfterSignUpConfirmation(event, { putIfAbsent })).resolves.toBe(event);
  expect(putIfAbsent).toHaveBeenCalledExactlyOnceWith({ sub: "buyer-1", name: "Ana" });
});

test("does not create a profile on password reset and lets a failed write be retried", async () => {
  const putIfAbsent = vi.fn().mockRejectedValueOnce(new Error("write failed")).mockResolvedValueOnce(undefined);
  const profileWriter = { putIfAbsent };
  const reset = { ...event, triggerSource: "PostConfirmation_ConfirmForgotPassword" } as const;

  await expect(saveProfileAfterSignUpConfirmation(reset, profileWriter)).resolves.toBe(reset);
  expect(putIfAbsent).not.toHaveBeenCalled();
  await expect(saveProfileAfterSignUpConfirmation(event, profileWriter)).rejects.toThrow();
  await expect(saveProfileAfterSignUpConfirmation(event, profileWriter)).resolves.toBe(event);
  expect(putIfAbsent).toHaveBeenCalledTimes(2);
});
