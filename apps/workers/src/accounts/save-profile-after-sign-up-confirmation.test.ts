import { DynamoDBClient, PutItemCommand } from "@aws-sdk/client-dynamodb";
import type { PostConfirmationTriggerEvent } from "aws-lambda";
import { afterEach, expect, test, vi } from "vitest";
import { handler, saveProfileAfterSignUpConfirmation } from "./save-profile-after-sign-up-confirmation";

const event: PostConfirmationTriggerEvent = {
  version: "1", region: "eu-west-1", userPoolId: "pool", userName: "username",
  callerContext: { awsSdkVersion: "test", clientId: "test-client" }, triggerSource: "PostConfirmation_ConfirmSignUp",
  request: { userAttributes: { sub: "buyer-1", email: "buyer@example.com", name: "Ana" } }, response: {},
};
afterEach(() => { vi.unstubAllEnvs(); });

test("password reset confirmation does not create a profile", async () => {
  const putIfAbsent = vi.fn();
  const passwordReset = { ...event, triggerSource: "PostConfirmation_ConfirmForgotPassword" } as const;

  await expect(saveProfileAfterSignUpConfirmation(passwordReset, { putIfAbsent })).resolves.toBe(passwordReset);
  expect(putIfAbsent).not.toHaveBeenCalled();
});

test.each(["sub", "email", "name"])("rejects confirmation when %s is absent", async (field) => {
  const putIfAbsent = vi.fn();
  const userAttributes = { ...event.request.userAttributes };
  delete userAttributes[field];

  await expect(saveProfileAfterSignUpConfirmation({
    ...event, request: { userAttributes },
  }, { putIfAbsent })).rejects.toThrow("Incomplete confirmed profile");
  expect(putIfAbsent).not.toHaveBeenCalled();
});

test("the Lambda entry point writes a confirmed profile and allows a failed delivery to be retried", async () => {
  vi.stubEnv("PROFILE_TABLE_NAME", "profiles");
  const client: { send(command: PutItemCommand): Promise<{ $metadata: object }> } = DynamoDBClient.prototype;
  const send = vi.spyOn(client, "send").mockRejectedValueOnce(new Error("database unavailable"))
    .mockResolvedValueOnce({ $metadata: {} });

  await expect(handler(event)).rejects.toThrow("database unavailable");
  await expect(handler(event)).resolves.toBe(event);
  expect(send).toHaveBeenCalledTimes(2);
  for (const [command] of send.mock.calls) {
    expect(command.input).toMatchObject({
      TableName: "profiles", ConditionExpression: "attribute_not_exists(PK)",
      Item: { PK: { S: "USER#buyer-1" }, SK: { S: "PROFILE" }, email: { S: "buyer@example.com" }, name: { S: "Ana" } },
    });
  }
});

test("the Lambda entry point fails fast on a missing table name", async () => {
  vi.stubEnv("PROFILE_TABLE_NAME", undefined);
  await expect(handler(event)).rejects.toThrow("PROFILE_TABLE_NAME is required");
});
