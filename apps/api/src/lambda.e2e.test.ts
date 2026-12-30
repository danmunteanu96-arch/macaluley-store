import {
  CodeMismatchException,
  CognitoIdentityProviderClient,
  ConfirmSignUpCommand,
  GetUserCommand,
  ResendConfirmationCodeCommand,
  SignUpCommand,
  TooManyRequestsException,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { ConditionalCheckFailedException, DynamoDBClient, GetItemCommand, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { GetParameterCommand, SSMClient, type GetParameterCommandOutput } from "@aws-sdk/client-ssm";
import type { APIGatewayProxyEventV2, APIGatewayProxyEventV2WithJWTAuthorizer, Context, PostConfirmationTriggerEvent } from "aws-lambda";
import { expect, test, vi } from "vitest";
import { COGNITO_USER_SCOPE } from "./modules/accounts/profile/profile-auth";
import { handler as confirmProfile } from "../../workers/src/accounts/save-profile-after-sign-up-confirmation";
import { handler } from "./lambda";

function event(path: string, payload: object): APIGatewayProxyEventV2 {
  return {
    version: "2.0", routeKey: `POST ${path}`, rawPath: path, rawQueryString: "",
    headers: { host: "example.test", "content-type": "application/json" },
    body: JSON.stringify(payload), isBase64Encoded: false,
    requestContext: {
      accountId: "test", apiId: "test", domainName: "example.test", domainPrefix: "example",
      requestId: "test-request", routeKey: `POST ${path}`, stage: "$default",
      time: "01/Jan/2026:00:00:00 +0000", timeEpoch: 0,
      http: { method: "POST", path, protocol: "HTTP/1.1", sourceIp: "127.0.0.1", userAgent: "vitest" },
    },
  };
}

const context: Context = {
  callbackWaitsForEmptyEventLoop: false,
  functionName: "test", functionVersion: "$LATEST", invokedFunctionArn: "local",
  memoryLimitInMB: "128", awsRequestId: "local-request", logGroupName: "local", logStreamName: "local",
  getRemainingTimeInMillis: () => 1000,
  done() {}, fail() {}, succeed() {},
};

test("Lambda proxy preserves neutral registration and maps Cognito failures to safe HTTP problems", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  vi.stubEnv("PROFILE_TABLE_NAME", "test-profiles");
  onTestFinished(() => { vi.unstubAllEnvs(); });
  type AccountCommand = SignUpCommand | ConfirmSignUpCommand | ResendConfirmationCodeCommand;
  const ssm: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } = SSMClient.prototype;
  const cognito: { send(command: AccountCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const loadClientId = vi.spyOn(ssm, "send").mockResolvedValue({ $metadata: {}, Parameter: { Value: "test-client" } });
  vi.spyOn(cognito, "send").mockImplementation(async (command) => {
    expect(command.input.ClientId).toBe("test-client");
    const details = { $metadata: {}, message: "private Cognito detail" };
    if (command instanceof SignUpCommand) throw new UsernameExistsException(details);
    if (command instanceof ConfirmSignUpCommand) throw new CodeMismatchException(details);
    throw new TooManyRequestsException(details);
  });

  async function invoke(path: string, payload: object) {
    const result = await handler(event(path, payload), context, () => {});
    if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
    return result;
  }

  const email = "test@example.com";
  const registered = await invoke("/v1/accounts", { email, password: "Safe-Test123!", name: "Test User" });
  expect(registered.statusCode).toBe(202);
  expect(JSON.parse(registered.body ?? "{}")).toEqual({ status: "accepted" });

  for (const [path, payload, status, code] of [
    ["/v1/accounts/confirm", { email, code: "000001" }, 400, "INVALID_CONFIRMATION_CODE"],
    ["/v1/accounts/resend-confirmation", { email }, 429, "RATE_LIMITED"],
  ] as const) {
    const response = await invoke(path, payload);
    expect(response.statusCode).toBe(status);
    expect(response.headers?.["content-type"]).toMatch(/^application\/problem\+json\b/);
    expect(response.body).not.toContain("private Cognito detail");
    expect(JSON.parse(response.body ?? "{}")).toMatchObject({ status, code, requestId: expect.any(String) });
  }
  expect(loadClientId).toHaveBeenCalledTimes(1);
});

function profileRequest(sub: string, tokenUse = "access", scopes = [COGNITO_USER_SCOPE]): APIGatewayProxyEventV2WithJWTAuthorizer {
  const base = event("/v1/me", {});
  return {
    ...base,
    headers: { authorization: `Bearer ${sub}-token`, host: "example.test" },
    routeKey: "GET /v1/me",
    rawQueryString: "sub=other-buyer",
    queryStringParameters: { sub: "other-buyer" },
    body: undefined,
    requestContext: {
      ...base.requestContext,
      routeKey: "GET /v1/me",
      http: { ...base.requestContext.http, method: "GET" },
      authorizer: { jwt: { claims: { sub, token_use: tokenUse }, scopes } },
    },
  };
}

function profileConfirmation(sub: string, name: string): PostConfirmationTriggerEvent {
  return {
    version: "1", region: "eu-west-1", userPoolId: "test-pool", userName: "cognito-username-not-sub",
    callerContext: { awsSdkVersion: "test", clientId: "test-client" },
    triggerSource: "PostConfirmation_ConfirmSignUp",
    request: { userAttributes: { sub, name } },
    response: {},
  };
}

test("confirmation creates one profile; /me reads only its caller and repairs a failed write", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  vi.stubEnv("PROFILE_TABLE_NAME", "test-profiles");
  onTestFinished(() => { vi.unstubAllEnvs(); });

  const rows = new Map<string, NonNullable<PutItemCommand["input"]["Item"]>>();
  let rejectNextWrite = false;
  const dynamo: { send(command: GetItemCommand | PutItemCommand): Promise<unknown> } = DynamoDBClient.prototype;
  const send = vi.spyOn(dynamo, "send").mockImplementation(async (command) => {
    expect(command.input.TableName).toBe("test-profiles");
    if (command instanceof PutItemCommand) {
      const item = command.input.Item!;
      const sub = item.sub.S!;
      if (rejectNextWrite) {
        rejectNextWrite = false;
        throw new Error("temporary write failure");
      }
      if (rows.has(sub)) throw new ConditionalCheckFailedException({ $metadata: {}, message: "Already exists" });
      rows.set(sub, item);
      return { $metadata: {} };
    }
    return { $metadata: {}, Item: rows.get(command.input.Key!.sub.S!) };
  });
  const cognito: { send(command: GetUserCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const getUser = vi.spyOn(cognito, "send").mockImplementation(async (command) => {
    expect(command.input.AccessToken).toBe("repair-buyer-token");
    return { UserAttributes: [{ Name: "sub", Value: "repair-buyer" }, { Name: "name", Value: "Repaired" }] };
  });

  await confirmProfile(profileConfirmation("buyer", "Ana"), context, () => {});
  await confirmProfile(profileConfirmation("buyer", "Should not overwrite"), context, () => {});
  await confirmProfile(profileConfirmation("other-buyer", "Other"), context, () => {});
  expect(rows.size).toBe(2);

  const before = send.mock.calls.length;
  for (const unauthorized of [profileRequest("buyer", "id"), profileRequest("buyer", "access", [])]) {
    const response = await handler(unauthorized, context, () => {});
    expect(response).toMatchObject({ statusCode: 401 });
  }
  expect(send.mock.calls.length).toBe(before);

  const firstRead = await handler(profileRequest("buyer"), context, () => {});
  expect(firstRead).toMatchObject({ statusCode: 200, body: JSON.stringify({ sub: "buyer", name: "Ana" }) });
  expect(getUser).not.toHaveBeenCalled();

  rejectNextWrite = true;
  await expect(confirmProfile(profileConfirmation("repair-buyer", "Repaired"), context, () => {}))
    .rejects.toMatchObject({ name: "ProfileUnavailable" });
  const repaired = await handler(profileRequest("repair-buyer"), context, () => {});
  expect(repaired).toMatchObject({ statusCode: 200, body: JSON.stringify({ sub: "repair-buyer", name: "Repaired" }) });
  expect(getUser).toHaveBeenCalledTimes(1);
  await handler(profileRequest("repair-buyer"), context, () => {});
  expect(getUser).toHaveBeenCalledTimes(1);
});
