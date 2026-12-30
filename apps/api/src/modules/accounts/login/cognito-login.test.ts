import {
  CognitoIdentityProviderClient,
  TooManyRequestsException,
  type InitiateAuthCommand,
  type InitiateAuthCommandOutput,
} from "@aws-sdk/client-cognito-identity-provider";
import { expect, test, vi } from "vitest";
import { CognitoAccountsService } from "../cognito/cognito-accounts.service";

function fixture() {
  const cognito = new CognitoIdentityProviderClient({});
  const client: { send(command: InitiateAuthCommand): Promise<InitiateAuthCommandOutput> } = cognito;
  const send = vi.spyOn(client, "send");
  const login = new CognitoAccountsService(cognito, async () => "test-client");
  return { send, login };
}

const credentials = { email: "ana@example.com", password: "test-password" };

const incompleteResponses: InitiateAuthCommandOutput[] = [
  { $metadata: {}, ChallengeName: "NEW_PASSWORD_REQUIRED", Session: "private-session" },
  { $metadata: {}, AuthenticationResult: { AccessToken: "access", IdToken: "id" } },
  { $metadata: {}, AuthenticationResult: { AccessToken: "access", RefreshToken: "refresh" } },
];

test.each(incompleteResponses)("does not expose a challenge session or incomplete tokens", async (response) => {
  const { send, login } = fixture();
  send.mockResolvedValue(response);
  await expect(login.login(credentials)).rejects.toMatchObject({ name: "LoginError", reason: "unavailable" });
});

test("maps Cognito throttling without keeping the provider message", async () => {
  const { send, login } = fixture();
  send.mockRejectedValue(new TooManyRequestsException({ $metadata: {}, message: "private detail" }));
  await expect(login.login(credentials)).rejects.toMatchObject({
    name: "LoginError", reason: "rate_limited", message: "rate_limited",
  });
});
