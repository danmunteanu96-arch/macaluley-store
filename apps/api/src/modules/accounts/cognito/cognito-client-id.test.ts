import { GetParameterCommand, type GetParameterCommandOutput } from "@aws-sdk/client-ssm";
import { expect, test, vi } from "vitest";
import { createCognitoClientIdReader } from "./cognito-client-id";

const parameterName = "/store/dev/accounts/client-id";
const configured = { $metadata: {}, Parameter: { Value: "dev-client" } };

test("concurrent callers share one SSM request and warm callers reuse the value", async () => {
  const send = vi.fn<(command: GetParameterCommand) => Promise<GetParameterCommandOutput>>()
    .mockResolvedValue(configured);
  const readClientId = createCognitoClientIdReader({ send }, parameterName);

  await expect(Promise.all([readClientId(), readClientId()])).resolves.toEqual(["dev-client", "dev-client"]);
  await expect(readClientId()).resolves.toBe("dev-client");
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(GetParameterCommand));
  expect(send.mock.calls[0][0].input).toEqual({ Name: parameterName });
});

test.each<GetParameterCommandOutput>([
  { $metadata: {} },
  { $metadata: {}, Parameter: { Value: "" } },
])("a missing client ID is not cached and a later read can recover", async (missing) => {
  const send = vi.fn<(command: GetParameterCommand) => Promise<GetParameterCommandOutput>>()
    .mockResolvedValueOnce(missing)
    .mockResolvedValueOnce(configured);
  const readClientId = createCognitoClientIdReader({ send }, parameterName);

  await expect(readClientId()).rejects.toThrow("Cognito client configuration is missing");
  await expect(readClientId()).resolves.toBe("dev-client");
  expect(send).toHaveBeenCalledTimes(2);
});

test("an SSM rejection does not leave the failed request cached", async () => {
  const send = vi.fn<(command: GetParameterCommand) => Promise<GetParameterCommandOutput>>()
    .mockRejectedValueOnce(new Error("SSM unavailable"))
    .mockResolvedValueOnce(configured);
  const readClientId = createCognitoClientIdReader({ send }, parameterName);

  await expect(readClientId()).rejects.toThrow("SSM unavailable");
  await expect(readClientId()).resolves.toBe("dev-client");
  expect(send).toHaveBeenCalledTimes(2);
});
