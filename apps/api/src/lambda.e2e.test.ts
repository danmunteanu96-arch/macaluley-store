import {
  CodeMismatchException,
  CognitoIdentityProviderClient,
  ConfirmSignUpCommand,
  ResendConfirmationCodeCommand,
  SignUpCommand,
  TooManyRequestsException,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider";
import { GetParameterCommand, SSMClient, type GetParameterCommandOutput } from "@aws-sdk/client-ssm";
import type { APIGatewayProxyEventV2, Context } from "aws-lambda";
import { expect, test, vi } from "vitest";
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
