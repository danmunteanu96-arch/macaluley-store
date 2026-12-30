import { expect, test } from "vitest";
import { COGNITO_USER_SCOPE } from "../apps/api/src/modules/accounts/profile/profile-auth";
import { App, Stack, type CfnElement } from "aws-cdk-lib";
import { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { Function, Code, Runtime } from "aws-cdk-lib/aws-lambda";
import { Match, Template } from "aws-cdk-lib/assertions";
import { configureInfrastructure } from "./main";

test("account infrastructure protects profile routes and scopes API and worker permissions", () => {
  const stack = new Stack(new App(), "Test");
  const api = new HttpApi(stack, "Api");
  const handler = new Function(stack, "Handler", {
    runtime: Runtime.NODEJS_24_X,
    handler: "index.handler",
    code: Code.fromInline("exports.handler = () => {};"),
  });
  const profileWorker = new Function(stack, "ProfileWorker", {
    runtime: Runtime.NODEJS_24_X,
    handler: "index.handler",
    code: Code.fromInline("exports.handler = () => {};"),
  });
  configureInfrastructure(stack, { environment: "dev", api, apiHandler: handler, profileWorker });
  const template = Template.fromStack(stack);
  template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
    RouteKey: "POST /v1/accounts",
    AuthorizationType: "NONE",
  });
  for (const route of ["POST /v1/accounts/confirm", "POST /v1/accounts/resend-confirmation"]) {
    template.hasResourceProperties("AWS::ApiGatewayV2::Route", { RouteKey: route, AuthorizationType: "NONE" });
  }
  template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
    RouteKey: "GET /v1/me", AuthorizationType: "JWT", AuthorizationScopes: [COGNITO_USER_SCOPE],
  });
  const poolId = template.getResourceId("AWS::Cognito::UserPool");
  const clientId = template.getResourceId("AWS::Cognito::UserPoolClient");
  template.hasResourceProperties("AWS::ApiGatewayV2::Authorizer", {
    JwtConfiguration: { Audience: [{ Ref: clientId }], Issuer: { "Fn::GetAtt": [poolId, "ProviderURL"] } },
  });
  const tableId = template.getResourceId("AWS::DynamoDB::Table", {
    Properties: { TableName: "store-dev-accounts-profiles" },
  });
  template.hasResourceProperties("AWS::DynamoDB::Table", {
    KeySchema: [{ AttributeName: "sub", KeyType: "HASH" }], BillingMode: "PAY_PER_REQUEST",
  });
  const write = { Action: "dynamodb:PutItem", Effect: "Allow", Resource: { "Fn::GetAtt": [tableId, "Arn"] } };
  const read = { ...write, Action: "dynamodb:GetItem" };
  const apiRole = stack.getLogicalId(handler.role!.node.defaultChild as CfnElement);
  const workerRole = stack.getLogicalId(profileWorker.role!.node.defaultChild as CfnElement);
  expect(workerRole).not.toBe(apiRole);
  template.hasResourceProperties("AWS::IAM::Policy", {
    Roles: [{ Ref: workerRole }], PolicyDocument: { Statement: [write] },
  });
  const ssm = {
    Action: "ssm:GetParameter",
    Effect: "Allow",
    Resource: { "Fn::Join": ["", Match.arrayWith([":parameter/store/dev/accounts/client-id"])] },
  };
  template.hasResourceProperties("AWS::IAM::Policy", {
    Roles: [{ Ref: apiRole }], PolicyDocument: { Statement: [ssm, write, read] },
  });
  const workerId = stack.getLogicalId(profileWorker.node.defaultChild as CfnElement);
  template.hasResourceProperties("AWS::Lambda::Permission", {
    Action: "lambda:InvokeFunction", Principal: "cognito-idp.amazonaws.com", SourceArn: { "Fn::GetAtt": [poolId, "Arn"] },
    FunctionName: { "Fn::GetAtt": [workerId, "Arn"] },
  });
  template.hasResourceProperties("AWS::Cognito::UserPool", {
    LambdaConfig: { PostConfirmation: { "Fn::GetAtt": [workerId, "Arn"] } },
    UsernameAttributes: ["email"],
    UsernameConfiguration: { CaseSensitive: false },
    AutoVerifiedAttributes: ["email"],
    AdminCreateUserConfig: { AllowAdminCreateUserOnly: false },
    Policies: {
      PasswordPolicy: Match.objectLike({
        MinimumLength: 12,
        RequireLowercase: true,
        RequireUppercase: true,
        RequireNumbers: true,
        RequireSymbols: true,
      }),
    },
  });
  template.hasResourceProperties("AWS::Cognito::UserPoolClient", {
    GenerateSecret: false,
    PreventUserExistenceErrors: "ENABLED",
  });
  template.hasResourceProperties("AWS::SSM::Parameter", { Name: "/store/dev/accounts/client-id", Type: "String" });
  template.hasResourceProperties("AWS::Lambda::Function", {
    Environment: { Variables: { COGNITO_CLIENT_ID_PARAMETER: "/store/dev/accounts/client-id" } },
  });
});
