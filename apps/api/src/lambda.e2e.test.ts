import {
  CodeMismatchException,
  ConfirmForgotPasswordCommand,
  ExpiredCodeException,
  ForgotPasswordCommand,
  CognitoIdentityProviderClient,
  ConfirmSignUpCommand,
  GetTokensFromRefreshTokenCommand,
  GetUserCommand,
  GlobalSignOutCommand,
  InitiateAuthCommand,
  NotAuthorizedException,
  UserNotConfirmedException,
  UserNotFoundException,
  ResendConfirmationCodeCommand,
  SignUpCommand,
  TooManyRequestsException,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { DynamoDBClient, GetItemCommand, PutItemCommand, type GetItemCommandOutput } from "@aws-sdk/client-dynamodb";
import { GetParameterCommand, SSMClient, type GetParameterCommandOutput } from "@aws-sdk/client-ssm";
import type { APIGatewayProxyEventV2, Context } from "aws-lambda";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { handler } from "./lambda";

function event(path: string, payload: object, authorization?: string): APIGatewayProxyEventV2 {
  return {
    version: "2.0", routeKey: `POST ${path}`, rawPath: path, rawQueryString: "",
    headers: { host: "example.test", "content-type": "application/json", authorization },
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

beforeEach(() => { vi.stubEnv("PROFILE_TABLE_NAME", "dev-profiles"); });
afterEach(() => { vi.unstubAllEnvs(); });

test("Lambda reads or repairs the caller's DynamoDB profile through the real route", async () => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  const key = { PK: { S: "USER#own-sub" }, SK: { S: "PROFILE" } };
  const dynamo: { send(command: GetItemCommand | PutItemCommand): Promise<GetItemCommandOutput> } = DynamoDBClient.prototype;
  let Item: GetItemCommandOutput["Item"];
  const send = vi.spyOn(dynamo, "send").mockImplementation(async command => {
    if (command instanceof PutItemCommand) {
      expect(command.input.ConditionExpression).toBe("attribute_not_exists(PK)");
      Item = command.input.Item;
      return { $metadata: {} };
    }
    expect(command.input).toEqual({ TableName: "dev-profiles", Key: key, ConsistentRead: true });
    return { $metadata: {}, Item };
  });
  const cognito: { send(command: GetUserCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const readConfirmed = vi.spyOn(cognito, "send").mockResolvedValue({
    UserAttributes: [
      { Name: "sub", Value: "own-sub" },
      { Name: "email", Value: "verified@example.com" },
      { Name: "email_verified", Value: "true" },
      { Name: "name", Value: "Verified Buyer" },
    ],
  });
  const base = event("/v1/me", {}, "Bearer test-access");
  const request = {
    ...base, routeKey: "GET /v1/me", body: undefined, rawQueryString: "sub=other&role=admin",
    requestContext: {
      ...base.requestContext, routeKey: "GET /v1/me", http: { ...base.requestContext.http, method: "GET" },
      authorizer: { jwt: { claims: { sub: "own-sub", token_use: "access", scope: "aws.cognito.signin.user.admin" }, scopes: [] } },
    },
  };

  for (let i = 0; i < 2; i++) {
    const result = await handler(request, context, () => {});
    if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
    expect(result.statusCode).toBe(200);
    expect(result.headers?.["cache-control"]).toBe("no-store");
    expect(JSON.parse(result.body ?? "{}")).toEqual({
      sub: "own-sub", email: "verified@example.com", name: "Verified Buyer", role: "buyer",
    });
  }
  expect(readConfirmed).toHaveBeenCalledExactlyOnceWith(expect.any(GetUserCommand));
  expect(readConfirmed.mock.calls[0][0].input).toEqual({ AccessToken: "test-access" });
  expect(send.mock.calls.map(([command]) => command.constructor.name)).toEqual([
    "GetItemCommand", "PutItemCommand", "GetItemCommand", "GetItemCommand",
  ]);
  expect(Item).toMatchObject(key);
});

test("Lambda proxy preserves neutral registration and maps Cognito failures to safe HTTP problems", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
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

test("login returns Cognito tokens without caching or logging credentials", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const ssm: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } = SSMClient.prototype;
  vi.spyOn(ssm, "send").mockResolvedValue({ $metadata: {}, Parameter: { Value: "test-client" } });
  const cognito: { send(command: InitiateAuthCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const send = vi.spyOn(cognito, "send").mockResolvedValue({
    AuthenticationResult: { AccessToken: "test-access", IdToken: "test-id", RefreshToken: "test-refresh" },
  });
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const password = "  exact-login-password  ";
  const result = await handler(event("/v1/accounts/login", { email: "ANA@example.com", password }), context, () => {});
  if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");

  expect(result.statusCode).toBe(200);
  expect(result.headers?.["cache-control"]).toBe("no-store");
  expect(JSON.parse(result.body ?? "{}")).toEqual({ accessToken: "test-access", idToken: "test-id", refreshToken: "test-refresh" });
  expect(send).toHaveBeenCalledTimes(1);
  const command = send.mock.calls[0][0];
  expect(command).toBeInstanceOf(InitiateAuthCommand);
  expect(command.input).toEqual({
    ClientId: "test-client", AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: { USERNAME: "ana@example.com", PASSWORD: password },
  });
  const logs = JSON.stringify(log.mock.calls);
  for (const secret of [password, "test-access", "test-id", "test-refresh"]) expect(logs).not.toContain(secret);
});

test.each([NotAuthorizedException, UserNotFoundException, UserNotConfirmedException])(
  "login returns the same 401 for %s without revealing account state",
  async (Failure) => {
    vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
    const ssm: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } = SSMClient.prototype;
    vi.spyOn(ssm, "send").mockResolvedValue({ $metadata: {}, Parameter: { Value: "test-client" } });
    const cognito: { send(command: InitiateAuthCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
    vi.spyOn(cognito, "send").mockRejectedValue(new Failure({ $metadata: {}, message: "private Cognito detail" }));
    const result = await handler(event("/v1/accounts/login", { email: "ana@example.com", password: "secret" }), context, () => {});
    if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
    expect(result.statusCode).toBe(401);
    expect(result.headers?.["cache-control"]).toBe("no-store");
    expect(JSON.parse(result.body ?? "{}")).toEqual({
      status: 401, code: "LOGIN_REJECTED", title: "Sign-in failed", requestId: expect.any(String),
    });
  },
);

test("refresh exchanges the existing refresh token for new access and ID tokens without logging or caching them", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const ssm: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } = SSMClient.prototype;
  vi.spyOn(ssm, "send").mockResolvedValue({ $metadata: {}, Parameter: { Value: "test-client" } });
  const cognito: { send(command: GetTokensFromRefreshTokenCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const send = vi.spyOn(cognito, "send").mockResolvedValue({
    AuthenticationResult: { AccessToken: "new-access", IdToken: "new-id" },
  });
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const refreshToken = "existing-refresh-token";
  const result = await handler(event("/v1/accounts/refresh", { refreshToken }), context, () => {});
  if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
  expect(result.statusCode).toBe(200);
  expect(result.headers?.["cache-control"]).toBe("no-store");
  expect(JSON.parse(result.body ?? "{}")).toEqual({ accessToken: "new-access", idToken: "new-id" });
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GetTokensFromRefreshTokenCommand));
  expect(send.mock.calls[0][0].input).toEqual({ ClientId: "test-client", RefreshToken: refreshToken });
  for (const token of [refreshToken, "new-access", "new-id"]) expect(JSON.stringify(log.mock.calls)).not.toContain(token);
});

test.each(["expired", "revoked"])("refresh returns a safe 401 for a refresh token that is %s", async (reason) => {
  const cognito: { send(command: GetTokensFromRefreshTokenCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  vi.spyOn(cognito, "send").mockRejectedValue(new NotAuthorizedException({
    $metadata: {}, message: "private Cognito detail: " + reason,
  }));
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  try {
    const ssm: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } = SSMClient.prototype;
    vi.spyOn(ssm, "send").mockResolvedValue({ $metadata: {}, Parameter: { Value: "test-client" } });
    const result = await handler(event("/v1/accounts/refresh", { refreshToken: "session-token" }), context, () => {});
    if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
    expect(result.statusCode).toBe(401);
    expect(result.headers?.["cache-control"]).toBe("no-store");
    expect(JSON.parse(result.body ?? "{}")).toEqual({
      status: 401, code: "SESSION_REFRESH_REJECTED", title: "Session renewal failed", requestId: expect.any(String),
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

test("refresh rejects missing or extra input without calling Cognito", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const cognito: { send(command: GetTokensFromRefreshTokenCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const send = vi.spyOn(cognito, "send");
  for (const body of [{}, { refreshToken: " " }, { refreshToken: "test-token", accessToken: "unexpected" }]) {
    const result = await handler(event("/v1/accounts/refresh", body), context, () => {});
    if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
    expect(result.statusCode).toBe(400);
    expect(JSON.parse(result.body ?? "{}")).toMatchObject({ code: "INVALID_REQUEST" });
  }
  expect(send).not.toHaveBeenCalled();
});

test("logout signs out the bearer token through Cognito without loading the app client ID", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const ssm: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } = SSMClient.prototype;
  const readClientId = vi.spyOn(ssm, "send").mockRejectedValue(new Error("Not needed for logout"));
  const cognito: { send(command: GlobalSignOutCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const send = vi.spyOn(cognito, "send").mockResolvedValue({ $metadata: {} });
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const result = await handler(event("/v1/accounts/logout", {}, "Bearer test-access"), context, () => {});
  if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
  expect(result.statusCode).toBe(204);
  expect(result.body || "").toBe("");
  expect(result.headers?.["cache-control"]).toBe("no-store");
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GlobalSignOutCommand));
  expect(send.mock.calls[0][0].input).toEqual({ AccessToken: "test-access" });
  expect(readClientId).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain("test-access");
});

test("logout rejects missing or malformed authorization without calling Cognito", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const cognito: { send(command: GlobalSignOutCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const send = vi.spyOn(cognito, "send");
  for (const header of [undefined, "Basic token", "Bearer first, Bearer second"]) {
    const result = await handler(event("/v1/accounts/logout", {}, header), context, () => {});
    if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
    expect(result.statusCode).toBe(401);
    expect(JSON.parse(result.body ?? "{}")).toMatchObject({ code: "LOGOUT_REJECTED" });
  }
  expect(send).not.toHaveBeenCalled();
});

test("logout does not report success if Cognito denies the access token", async ({ onTestFinished }) => {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const cognito: { send(command: GlobalSignOutCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  vi.spyOn(cognito, "send").mockRejectedValue(
    new NotAuthorizedException({ $metadata: {}, message: "private Cognito detail" }),
  );
  const result = await handler(event("/v1/accounts/logout", {}, "Bearer expired-access"), context, () => {});
  if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
  expect(result.statusCode).toBe(401);
  expect(JSON.parse(result.body ?? "{}")).toEqual({
    status: 401, code: "LOGOUT_REJECTED", title: "Sign-out failed", requestId: expect.any(String),
  });
});

function passwordResetFixture() {
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  const ssm: { send(command: GetParameterCommand): Promise<GetParameterCommandOutput> } = SSMClient.prototype;
  vi.spyOn(ssm, "send").mockResolvedValue({ $metadata: {}, Parameter: { Value: "test-client" } });
  const cognito: { send(command: ForgotPasswordCommand | ConfirmForgotPasswordCommand): Promise<unknown> } = CognitoIdentityProviderClient.prototype;
  const send = vi.spyOn(cognito, "send");
  const post = async (suffix: string, payload: object) => {
    const result = await handler(event(`/v1/accounts/password-reset${suffix}`, payload), context, () => {});
    if (!result || typeof result === "string") throw new Error("Expected a Lambda HTTP response");
    return result;
  };
  return { send, post };
}

test("reset requests hide account existence and delivery details", async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const { send, post } = passwordResetFixture();
  send.mockResolvedValueOnce({ CodeDeliveryDetails: { Destination: "a***@example.com" } });
  send.mockRejectedValueOnce(new UserNotFoundException({ $metadata: {}, message: "No such user" }));
  for (const email of ["ANA@example.com", "missing@example.com"]) {
    const result = await post("", { email });
    expect(result.statusCode).toBe(202);
    expect(result.headers?.["cache-control"]).toBe("no-store");
    expect(JSON.parse(result.body ?? "{}")).toEqual({ status: "accepted" });
  }
  expect(send.mock.calls[0][0]).toBeInstanceOf(ForgotPasswordCommand);
  expect(send.mock.calls[0][0].input).toEqual({ ClientId: "test-client", Username: "ana@example.com" });
});

const resetInput = { email: "ANA@example.com", code: "001234", password: "New-Safe123!" };

test("reset confirmation sends one Cognito command and does not log the code or password", async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const { send, post } = passwordResetFixture();
  send.mockResolvedValue({ $metadata: {} });
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const result = await post("/confirm", resetInput);
  expect(result.statusCode).toBe(204);
  expect(result.body || "").toBe("");
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(ConfirmForgotPasswordCommand));
  expect(send.mock.calls[0][0].input).toEqual({
    ClientId: "test-client", Username: "ana@example.com", ConfirmationCode: "001234", Password: resetInput.password,
  });
  for (const value of [resetInput.code, resetInput.password]) expect(JSON.stringify(log.mock.calls)).not.toContain(value);
});

test.each([CodeMismatchException, ExpiredCodeException])("reset confirmation rejects an unusable code", async (Failure) => {
  try {
    const { send, post } = passwordResetFixture();
    send.mockRejectedValue(new Failure({ $metadata: {}, message: "private Cognito detail" }));
    const result = await post("/confirm", resetInput);
    expect(result.statusCode).toBe(400);
    expect(JSON.parse(result.body ?? "{}")).toEqual({
      status: 400, code: "INVALID_PASSWORD_RESET_CODE", title: "Invalid or expired reset code", requestId: expect.any(String),
    });
    expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(ConfirmForgotPasswordCommand));
  } finally {
    vi.unstubAllEnvs();
  }
});

test("reset validation rejects invalid email, code type, and weak password before calling Cognito", async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const { send, post } = passwordResetFixture();
  for (const body of [{ ...resetInput, email: "not-email" }, { ...resetInput, code: 1234 }, { ...resetInput, password: "weak" }]) {
    const result = await post("/confirm", body);
    expect(result.statusCode).toBe(400);
    expect(JSON.parse(result.body ?? "{}")).toMatchObject({ code: "INVALID_REQUEST" });
  }
  expect(send).not.toHaveBeenCalled();
});
