import "reflect-metadata";
import serverlessExpress from "@codegenie/serverless-express";
import type { APIGatewayProxyEventV2, APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyStructuredResultV2, Context } from "aws-lambda";
import { NestFactory } from "@nestjs/core";
import { expect, onTestFinished, test, vi } from "vitest";
import { ProblemFilter } from "../../../common/errors/http-error-handler/problem.filter";
import { ME_SERVICE, MeController } from "./me.controller";
import { MeService } from "./me.service";

type Claims = APIGatewayProxyEventV2WithJWTAuthorizer["requestContext"]["authorizer"]["jwt"]["claims"];
const claims = { token_use: "access", sub: "own-sub", scope: "aws.cognito.signin.user.admin" };
const confirmed = { sub: "own-sub", email: "verified@example.com", name: "Verified Cognito Name" };
const saved = { sub: "own-sub", email: "persisted@example.com", name: "Persisted Name", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
const bearer = "Bearer access-token";

function event(jwtClaims: Claims | undefined, authorization: string | undefined) {
  return {
    version: "2.0", routeKey: "GET /v1/me", rawPath: "/v1/me", rawQueryString: "sub=other&role=admin",
    headers: { authorization, "x-sub": "other", "x-role": "admin" },
    requestContext: {
      accountId: "local", apiId: "local", domainName: "local", domainPrefix: "local",
      http: { method: "GET", path: "/v1/me", protocol: "HTTP/1.1", sourceIp: "127.0.0.1", userAgent: "test" },
      requestId: "local", routeKey: "GET /v1/me", stage: "$default", time: "", timeEpoch: 0,
      ...(jwtClaims ? { authorizer: { jwt: { claims: jwtClaims, scopes: ["aws.cognito.signin.user.admin"] } } } : {}),
    },
    isBase64Encoded: false,
  } satisfies APIGatewayProxyEventV2;
}

async function setup() {
  const lookup = vi.fn<(sub: string) => Promise<typeof saved | undefined>>().mockResolvedValue(saved);
  const readConfirmed = vi.fn<(token: string) => Promise<typeof confirmed>>().mockResolvedValue(confirmed);
  const provision = vi.fn<(profile: typeof confirmed) => Promise<void>>().mockResolvedValue(undefined);
  const app = await NestFactory.create({
    module: class TestModule {}, controllers: [MeController],
    providers: [{ provide: ME_SERVICE, useValue: new MeService({ findBySub: lookup, readConfirmed, provision }) }],
  }, { logger: false, abortOnError: false });
  onTestFinished(() => app.close());
  app.setGlobalPrefix("v1");
  app.useGlobalFilters(new ProblemFilter());
  await app.init();
  const proxy = serverlessExpress<APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2>({ app: app.getHttpAdapter().getInstance() });
  async function request(jwtClaims?: Claims, header?: string) {
    const response = await proxy(event(jwtClaims, header), {} as Context, () => {});
    if (!response) throw new Error("Missing HTTP response");
    return response;
  }
  return { lookup, readConfirmed, provision, request };
}

test.each(["buyer", "admin"] as const)("returns only the caller's persisted profile as %s", async role => {
  const { request, lookup, readConfirmed } = await setup();
  const result = await request(role === "admin" ? { ...claims, "cognito:groups": ["admin"] } : claims, bearer);
  expect(result.statusCode).toBe(200);
  expect(result.headers?.["cache-control"]).toBe("no-store");
  expect(JSON.parse(result.body!)).toEqual({ sub: "own-sub", email: "persisted@example.com", name: "Persisted Name", role });
  expect(lookup.mock.calls).toEqual([["own-sub"]]);
  expect(readConfirmed).not.toHaveBeenCalled();
});

test.each([
  { header: bearer }, // Gateway did not authorize this request.
  { jwt: claims },
  { jwt: claims, header: "Basic access-token" },
  { jwt: claims, header: "Bearer token, Bearer second" },
  { jwt: { token_use: "id", sub: claims.sub }, header: bearer },
  { jwt: { token_use: "access", sub: claims.sub }, header: bearer },
  { jwt: { ...claims, scope: "openid" }, header: bearer },
])("rejects unauthenticated HTTP requests (%j)", async ({ jwt, header }) => {
  const { request, lookup } = await setup();
  const result = await request(jwt, header);
  expect(result.statusCode).toBe(401);
  expect(result.headers?.["content-type"]).toMatch(/^application\/problem\+json/);
  expect(JSON.parse(result.body!)).toMatchObject({ status: 401, code: "UNAUTHORIZED" });
  expect(lookup).not.toHaveBeenCalled();
});

test("provisions from Cognito only on a miss and returns a fresh persisted read", async () => {
  const { request, lookup, readConfirmed, provision } = await setup();
  lookup.mockResolvedValueOnce(undefined);
  provision.mockImplementationOnce(async () => expect(lookup).toHaveBeenCalledTimes(1));
  const result = await request(claims, bearer);
  expect(result.statusCode).toBe(200);
  expect(JSON.parse(result.body!)).toEqual({ sub: "own-sub", email: "persisted@example.com", name: "Persisted Name", role: "buyer" });
  expect(readConfirmed.mock.calls).toEqual([["access-token"]]);
  expect(provision.mock.calls).toEqual([[confirmed]]);
  expect(lookup.mock.calls).toEqual([["own-sub"], ["own-sub"]]);
});

test("does not provision a different subject returned by Cognito", async () => {
  const { request, lookup, readConfirmed, provision } = await setup();
  lookup.mockResolvedValueOnce(undefined);
  readConfirmed.mockResolvedValueOnce({ ...confirmed, sub: "other" });
  const result = await request(claims, bearer);
  expect(result.statusCode).toBe(401);
  expect(provision).not.toHaveBeenCalled();
});

test.each(["no persisted item", "write failure", "wrong persisted subject"])(
  "does not leak a profile or upstream details after %s", async failure => {
    const { request, lookup, provision } = await setup();
    lookup.mockResolvedValueOnce(undefined);
    if (failure === "no persisted item") lookup.mockResolvedValueOnce(undefined);
    if (failure === "wrong persisted subject") lookup.mockResolvedValueOnce({ ...saved, sub: "other" });
    if (failure === "write failure") provision.mockRejectedValueOnce(new Error("private AWS details"));
    const result = await request(claims, bearer);
    expect(result.statusCode).toBe(500);
    expect(JSON.parse(result.body!)).toMatchObject({ code: "INTERNAL_ERROR" });
    expect(result.body).not.toMatch(/private AWS details|persisted@example\.com/);
  },
);
