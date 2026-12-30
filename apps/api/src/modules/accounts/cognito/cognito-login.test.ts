import { TooManyRequestsException, type InitiateAuthCommandOutput } from "@aws-sdk/client-cognito-identity-provider";
import { expect, test, vi } from "vitest";
import { CognitoLogin } from "./cognito-login";

const credentials = { email: "ana@example.com", password: "test-password" };

const incompleteResponses: InitiateAuthCommandOutput[] = [
  { $metadata: {}, ChallengeName: "NEW_PASSWORD_REQUIRED", Session: "private-session" },
  { $metadata: {}, AuthenticationResult: { AccessToken: "access", IdToken: "id" } },
];

test.each(incompleteResponses)("does not expose a challenge session or incomplete tokens", async (response) => {
  const login = new CognitoLogin({ send: vi.fn().mockResolvedValue(response) }, async () => "test-client");
  await expect(login.login(credentials)).rejects.toMatchObject({ name: "LoginError", reason: "unavailable" });
});

test("maps Cognito throttling without keeping the provider message", async () => {
  const send = vi.fn().mockRejectedValue(new TooManyRequestsException({ $metadata: {}, message: "private detail" }));
  const login = new CognitoLogin({ send }, async () => "test-client");
  await expect(login.login(credentials)).rejects.toMatchObject({
    name: "LoginError", reason: "rate_limited", message: "rate_limited",
  });
});
