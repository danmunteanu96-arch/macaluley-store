import { GetUserCommand, NotAuthorizedException, UserNotFoundException, type GetUserCommandOutput } from "@aws-sdk/client-cognito-identity-provider";
import { UnauthorizedException } from "@nestjs/common";
import { expect, test, vi } from "vitest";
import { readCognitoConfirmedProfile } from "./cognito-confirmed-profile";

const attributes = [
  { Name: "sub", Value: "own-sub" },
  { Name: "email", Value: "verified@example.com" },
  { Name: "email_verified", Value: "true" },
  { Name: "name", Value: "Verified Name" },
  { Name: "custom:role", Value: "admin" },
];
const output: GetUserCommandOutput = { $metadata: {}, Username: "cognito-user", UserAttributes: attributes };

test("reads the confirmed profile using the caller's access token, not IAM or user parameters", async () => {
  const send = vi.fn<(command: GetUserCommand) => Promise<GetUserCommandOutput>>().mockResolvedValue(output);
  await expect(readCognitoConfirmedProfile({ send }, "caller-token")).resolves.toEqual({
    sub: "own-sub", email: "verified@example.com", name: "Verified Name",
  });
  const [[command]] = send.mock.calls;
  expect(command).toBeInstanceOf(GetUserCommand);
  expect(command.input).toEqual({ AccessToken: "caller-token" });
});

test.each([
  { label: "missing attribute list", value: undefined },
  ...["sub", "email", "email_verified", "name"].map(key => ({
    label: "missing " + key, value: attributes.filter(({ Name }) => Name !== key),
  })),
  ...["sub", "email", "name"].map(key => ({
    label: "blank " + key, value: attributes.map(attr => attr.Name === key ? { ...attr, Value: " " } : attr),
  })),
  { label: "unverified email", value: attributes.map(attr => attr.Name === "email_verified" ? { ...attr, Value: "false" } : attr) },
])("rejects Cognito profile: $label", async ({ value }) => {
  const send = async () => ({ ...output, UserAttributes: value });
  await expect(readCognitoConfirmedProfile({ send }, "token")).rejects.toBeInstanceOf(UnauthorizedException);
});

test.each([NotAuthorizedException, UserNotFoundException])("rejects a Cognito session denied by %s", async Failure => {
  const send = async () => { throw new Failure({ $metadata: {}, message: "private detail" }); };
  await expect(readCognitoConfirmedProfile({ send }, "token")).rejects.toBeInstanceOf(UnauthorizedException);
});

test("does not misclassify provider outages as unauthorized", async () => {
  const failure = new Error("provider unavailable");
  const send = async () => { throw failure; };
  await expect(readCognitoConfirmedProfile({ send }, "token")).rejects.toBe(failure);
});
