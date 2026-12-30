import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CognitoIdentityProviderClient, SignUpCommand, UsernameExistsException,
  type SignUpCommandInput,
} from "@aws-sdk/client-cognito-identity-provider";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";
import { CognitoSignUp } from "./cognito-sign-up";
import { AccountAlreadyExists } from "./registration.errors";

const input = { name: "  Ana Test  ", email: "ANA@example.com", password: "Safe-Test123!" };

test("AWS adapter uses the SSM client ID and sends only registration fields to Cognito", async (t) => {
  const parameterName = "/store/dev/accounts/client-id";
  const cognito = new CognitoIdentityProviderClient({});
  const ssm = new SSMClient({});
  const commands: SignUpCommandInput[] = [];
  const duplicate = new UsernameExistsException({ $metadata: {}, message: "Duplicate username" });

  t.mock.method(cognito, "send", async (command: SignUpCommand) => {
    commands.push(command.input);
    if (commands.length === 2) throw duplicate;
  });
  const readParameter = t.mock.method(ssm, "send", async (command: GetParameterCommand) => {
    assert.deepEqual(command.input, { Name: parameterName });
    return { Parameter: { Value: "app-client-id" } };
  });

  const adapter = new CognitoSignUp(cognito, ssm, parameterName);
  await adapter.signUp(input);
  await assert.rejects(adapter.signUp(input), AccountAlreadyExists);
  assert.equal(readParameter.mock.callCount(), 1);
  assert.deepEqual(
    commands,
    Array(2).fill({
      ClientId: "app-client-id",
      Username: input.email,
      Password: input.password,
      UserAttributes: [
        { Name: "email", Value: input.email },
        { Name: "name", Value: input.name },
      ],
    }),
  );
});
