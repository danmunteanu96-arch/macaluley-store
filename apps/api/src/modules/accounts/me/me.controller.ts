import serverlessExpress from "@codegenie/serverless-express";
import { Controller, Get, Header, Headers, Inject, UnauthorizedException } from "@nestjs/common";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { accessIdentity, requireIdentity } from "./access";
import type { MeService } from "./me.service";

export const ME_SERVICE = Symbol("MeService");

@Controller("me")
export class MeController {
  constructor(@Inject(ME_SERVICE) private readonly me: MeService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  read(@Headers("authorization") authorization: string | undefined): ReturnType<MeService["read"]> {
    const event = serverlessExpress.getCurrentInvoke().event as APIGatewayProxyEventV2WithJWTAuthorizer | undefined;
    const claims = event?.requestContext.authorizer?.jwt?.claims;
    const identity = requireIdentity(accessIdentity(claims));
    const scope = claims?.scope;
    if (typeof scope !== "string" || !scope.split(" ").includes("aws.cognito.signin.user.admin")) {
      throw new UnauthorizedException();
    }
    const accessToken = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i.exec(authorization ?? "")?.[1];
    if (!accessToken) throw new UnauthorizedException();
    return this.me.read(identity, accessToken);
  }
}
