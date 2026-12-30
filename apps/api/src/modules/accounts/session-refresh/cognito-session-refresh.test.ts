import { CognitoIdentityProviderClient, type GetTokensFromRefreshTokenCommand, type GetTokensFromRefreshTokenCommandOutput } from "@aws-sdk/client-cognito-identity-provider";
import { expect, test, vi } from "vitest";
import { CognitoAccountsService } from "../cognito/cognito-accounts.service";

const results: GetTokensFromRefreshTokenCommandOutput[] = [
  { $metadata: {} },
  { $metadata: {}, AuthenticationResult: { AccessToken: "access" } },
];

test.each(results)("rejects renewal when Cognito does not return both tokens", async (response) => {
  const cognito = new CognitoIdentityProviderClient({});
  const client: { send(command: GetTokensFromRefreshTokenCommand): Promise<GetTokensFromRefreshTokenCommandOutput> } = cognito;
  vi.spyOn(client, "send").mockResolvedValue(response);
  const accounts = new CognitoAccountsService(cognito, async () => "test-client");

  await expect(accounts.refresh("refresh")).rejects.toMatchObject({ reason: "unavailable" });
});
