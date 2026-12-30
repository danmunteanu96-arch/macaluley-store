import {
  CodeMismatchException, CognitoIdentityProviderClient, ConfirmSignUpCommand, ExpiredCodeException, InvalidParameterException,
  LimitExceededException, NotAuthorizedException, ResendConfirmationCodeCommand,
  TooManyFailedAttemptsException, TooManyRequestsException, UserNotFoundException,
} from "@aws-sdk/client-cognito-identity-provider";
import { expect, test, vi } from "vitest";
import { CognitoAccountsService } from "../cognito/cognito-accounts.service";

const input = { email: "ana@example.com", code: "001234" };
const metadata = { $metadata: {}, message: "provider-only detail" };

function fixture() {
  const cognito = new CognitoIdentityProviderClient({});
  const client: { send(command: ConfirmSignUpCommand | ResendConfirmationCodeCommand): Promise<unknown> } = cognito;
  const send = vi.spyOn(client, "send").mockResolvedValue({ $metadata: {} });
  const adapter = new CognitoAccountsService(cognito, async () => "app-client-id");
  return { send, adapter };
}

test("sends confirmation and resend commands without allowing alias takeover", async () => {
  const { send, adapter } = fixture();

  await adapter.confirm(input);
  await adapter.resend(input.email);

  expect(send.mock.calls[0][0]).toBeInstanceOf(ConfirmSignUpCommand);
  expect(send.mock.calls[0][0].input).toEqual({
    ClientId: "app-client-id", Username: input.email, ConfirmationCode: input.code, ForceAliasCreation: false,
  });
  expect(send.mock.calls[1][0]).toBeInstanceOf(ResendConfirmationCodeCommand);
  expect(send.mock.calls[1][0].input).toEqual({ ClientId: "app-client-id", Username: input.email });
});

test.each([
  [new CodeMismatchException(metadata), "invalid_code"],
  [new UserNotFoundException(metadata), "invalid_code"],
  [new NotAuthorizedException(metadata), "invalid_code"],
  [new ExpiredCodeException(metadata), "expired_code"],
  [new TooManyFailedAttemptsException(metadata), "rate_limited"],
  [new TooManyRequestsException(metadata), "rate_limited"],
  [new Error("network failure"), "unavailable"],
])("maps Cognito confirmation error %s to %s", async (error, reason) => {
  const { send, adapter } = fixture();
  send.mockRejectedValue(error);

  await expect(adapter.confirm(input)).rejects.toMatchObject({ reason });
});

test.each([
  new UserNotFoundException(metadata),
  new InvalidParameterException(metadata),
  new NotAuthorizedException(metadata),
])("resend stays neutral for ineligible accounts (%s)", async (error) => {
  const { send, adapter } = fixture();
  send.mockRejectedValue(error);

  await expect(adapter.resend(input.email)).resolves.toBeUndefined();
});

test.each([
  [new LimitExceededException(metadata), "rate_limited"],
  [new TooManyRequestsException(metadata), "rate_limited"],
  [new Error("network failure"), "unavailable"],
])("maps Cognito resend error %s to %s", async (error, reason) => {
  const { send, adapter } = fixture();
  send.mockRejectedValue(error);

  await expect(adapter.resend(input.email)).rejects.toMatchObject({ reason });
});
