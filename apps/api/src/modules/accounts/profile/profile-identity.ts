import serverlessExpress from "@codegenie/serverless-express";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import { ProfileIdentityRejected } from "../../../common/errors/accounts/profile.errors";
import { COGNITO_USER_SCOPE } from "./profile-auth";
import type { ProfileIdentity } from "./profile.contract";

export function readProfileIdentity(authorization: string | undefined): ProfileIdentity {
  const event = serverlessExpress.getCurrentInvoke().event as APIGatewayProxyEventV2WithJWTAuthorizer | undefined;
  const jwt = event?.requestContext?.authorizer?.jwt;
  const sub = jwt?.claims.sub;
  const accessToken = /^Bearer\s+([^\s]+)$/i.exec(authorization ?? "")?.[1];
  if (
    typeof sub !== "string" ||
    !sub ||
    jwt?.claims.token_use !== "access" ||
    !accessToken ||
    !jwt.scopes?.includes(COGNITO_USER_SCOPE)
  )
    throw new ProfileIdentityRejected();
  return { sub, accessToken };
}
