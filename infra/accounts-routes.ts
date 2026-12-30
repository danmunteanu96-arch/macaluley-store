import { HttpMethod, HttpNoneAuthorizer, type HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import type { Function } from "aws-cdk-lib/aws-lambda";

interface AccountRouteProps {
  api: HttpApi;
  handler: Function;
  issuer: string;
  clientId: string;
}

export function addAccountRoutes({ api, handler, issuer, clientId }: AccountRouteProps): void {
  const routes = {
    Registration: "/v1/accounts",
    ConfirmAccount: "/v1/accounts/confirm",
    ResendConfirmation: "/v1/accounts/resend-confirmation",
    Login: "/v1/accounts/login",
    RefreshSession: "/v1/accounts/refresh",
    RequestPasswordReset: "/v1/accounts/password-reset",
    ConfirmPasswordReset: "/v1/accounts/password-reset/confirm",
  } as const;
  for (const [name, path] of Object.entries(routes)) {
    api.addRoutes({
      path,
      methods: [HttpMethod.POST],
      authorizer: new HttpNoneAuthorizer(),
      integration: new HttpLambdaIntegration(name, handler),
    });
  }

  api.addRoutes({
    path: "/v1/accounts/logout",
    methods: [HttpMethod.POST],
    authorizer: new HttpJwtAuthorizer("LogoutToken", issuer, {
      jwtAudience: [clientId],
    }),
    authorizationScopes: ["aws.cognito.signin.user.admin"],
    integration: new HttpLambdaIntegration("Logout", handler),
  });
}
