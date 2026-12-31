import type serverlessExpress from "@codegenie/serverless-express";
import type { APIGatewayProxyEventV2, Context } from "aws-lambda";
import { beforeEach, expect, test, vi } from "vitest";

const { configure, run, init } = vi.hoisted(() => ({
  configure: vi.fn<(options: Parameters<typeof serverlessExpress>[0]) => unknown>(),
  run: vi.fn(),
  init: vi.fn(),
}));

vi.mock("@codegenie/serverless-express", () => ({ default: configure }));
vi.mock("./app", () => ({
  createApp: () => ({ init, getHttpAdapter: () => ({ getInstance: () => ({}) }) }),
}));

beforeEach(() => {
  vi.stubEnv("PROFILE_TABLE_NAME", "dev-profiles");
  vi.resetModules();
  configure.mockReset().mockReturnValue(run);
  run.mockReset().mockResolvedValue({ statusCode: 200 });
  init.mockReset().mockResolvedValue(undefined);
});

async function invoke() {
  const { handler } = await import("./lambda.js");
  // The mocked HTTP bridge does not read the event or context.
  return handler({} as APIGatewayProxyEventV2, {} as Context, () => {});
}

test("a failed cold start can retry after the client ID parameter is configured", async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllEnvs(); });
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", undefined);
  await expect(invoke()).rejects.toThrow("COGNITO_CLIENT_ID_PARAMETER is required");
  expect(configure).not.toHaveBeenCalled();

  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  await expect(invoke()).resolves.toEqual({ statusCode: 200 });
  await expect(invoke()).resolves.toEqual({ statusCode: 200 });
  expect(init).toHaveBeenCalledTimes(1);
  expect(configure).toHaveBeenCalledTimes(1);
});

test("requires the profile table configuration on cold start", async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllEnvs(); });
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  vi.stubEnv("PROFILE_TABLE_NAME", undefined);

  await expect(invoke()).rejects.toThrow("PROFILE_TABLE_NAME is required");
  expect(configure).not.toHaveBeenCalled();
});

test("fails safely instead of returning an empty response if the bridge produces none", async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllEnvs(); });
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  run.mockImplementationOnce((_event, _context, callback: () => void) => { callback(); });
  await expect(invoke()).rejects.toThrow("HTTP adapter returned no response");
});

test("adapter logging suppresses raw provider details at every level", async ({ onTestFinished }) => {
  onTestFinished(() => { vi.unstubAllEnvs(); });
  vi.stubEnv("COGNITO_CLIENT_ID_PARAMETER", "/store/dev/accounts/client-id");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const debug = vi.spyOn(console, "debug").mockImplementation(() => {});
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await invoke();
  const logger = configure.mock.calls[0][0].log;
  if (!logger) throw new Error("Expected adapter logger");
  const detail = "private adapter detail";
  logger.error?.(detail);
  logger.warn?.(detail);
  logger.info?.(detail);
  logger.debug?.(detail);
  logger.verbose?.(detail);
  expect(error).toHaveBeenCalledExactlyOnceWith("HTTP adapter failure");
  for (const suppressed of [warn, info, debug, log]) expect(suppressed).not.toHaveBeenCalled();
});
