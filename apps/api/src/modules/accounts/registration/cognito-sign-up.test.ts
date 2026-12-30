import assert from "node:assert/strict";
import { test, vi } from "vitest";
import {
  CognitoIdentityProviderClient, SignUpCommand, UsernameExistsException,
  type SignUpCommandInput, type SignUpCommandOutput,
} from "@aws-sdk/client-cognito-identity-provider";
import { GetParameterCommand, SSMClient, type GetParameterCommandOutput } from "@aws-sdk/client-ssm";
import { createCognitoClientIdReader } from "../infrastructure/cognito-client-id";
import { CognitoSignUp } from "./cognito-sign-up";
import { AccountAlreadyExists } from "./registration.errors";

const input = { name: "  Ana Test  ", email: "ANA@example.com", password: "Safe-Test123!" };

test("AWS adapter uses the SSM client ID and sends only registration fields to Cognito", async () => {
  const parameterName = "/store/dev/accounts/client-id";
  const cognito = new CognitoIdentityProviderClient({});
  const ssm = new SSMClient({});
  const commands: SignUpCommandInput[] = [];
  const duplicate = new UsernameExistsException({ $metadata: {}, message: "Duplicate username" });

  const signUpClient: { send(command: SignUpCommand): Promise<SignUpCommandOutput> } = cognito;
  vi.spyOn(signUpClient, "send").mockImplementation(async (command) => {
    commands.push(command.input);
    if (commands.length === 2) throw duplicate;
    return { $metadata: {}, UserConfirmed: false, UserSub: "test-sub" };
  });
  const parameterClient: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } = ssm;
  const readParameter = vi.spyOn(parameterClient, "send").mockImplementation(async (command) => {
    assert.deepEqual(command.input, { Name: parameterName });
    return { $metadata: {}, Parameter: { Value: "app-client-id" } };
  });

  const adapter = new CognitoSignUp(cognito, createCognitoClientIdReader(ssm, parameterName));
  await adapter.signUp(input);
  await assert.rejects(adapter.signUp(input), AccountAlreadyExists);
  assert.equal(readParameter.mock.calls.length, 1);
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
