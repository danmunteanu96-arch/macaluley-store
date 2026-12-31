import { test } from "vitest";
import { App, Stack } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { HttpApi } from "aws-cdk-lib/aws-apigatewayv2";
import { Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";
import { configureInfrastructure } from "./main";

test("Cognito invokes the dedicated worker, whose only table permission is PutItem", () => {
  const stack = new Stack(new App(), "Test");
  const api = new HttpApi(stack, "Api");
  const props = {
    runtime: Runtime.NODEJS_24_X, handler: "index.handler",
    code: Code.fromInline("exports.handler = () => {};"),
  };
  const handler = new Function(stack, "Handler", props);
  const profileWorker = new Function(stack, "ProfileWorker", props);
  configureInfrastructure(stack, { environment: "dev", api, handler, profileWorker });
  const template = Template.fromStack(stack);
  const workerArn = { "Fn::GetAtt": [Match.stringLikeRegexp("^ProfileWorker"), "Arn"] };
  const table = Match.stringLikeRegexp("^AccountProfilesTable");

  template.hasResource("AWS::DynamoDB::Table", {
    DeletionPolicy: "Delete",
    Properties: {
      TableName: "store-dev-accounts-profiles",
      AttributeDefinitions: [{ AttributeName: "PK", AttributeType: "S" }, { AttributeName: "SK", AttributeType: "S" }],
      KeySchema: [{ AttributeName: "PK", KeyType: "HASH" }, { AttributeName: "SK", KeyType: "RANGE" }],
      BillingMode: "PAY_PER_REQUEST",
      GlobalSecondaryIndexes: Match.absent(),
      LocalSecondaryIndexes: Match.absent(),
    },
  });
  template.hasResourceProperties("AWS::Cognito::UserPool", { LambdaConfig: { PostConfirmation: workerArn } });
  template.hasResourceProperties("AWS::Lambda::Permission", {
    Action: "lambda:InvokeFunction",
    Principal: "cognito-idp.amazonaws.com",
    FunctionName: workerArn,
    SourceArn: { "Fn::GetAtt": [Match.stringLikeRegexp("^AccountsPool"), "Arn"] },
  });
  template.hasResourceProperties("AWS::Lambda::Function", {
    Environment: { Variables: { PROFILE_TABLE_NAME: { Ref: table } } },
    Role: { "Fn::GetAtt": [Match.stringLikeRegexp("^ProfileWorkerServiceRole"), "Arn"] },
  });
  template.hasResourceProperties("AWS::IAM::Policy", {
    Roles: [{ Ref: Match.stringLikeRegexp("^ProfileWorkerServiceRole") }],
    PolicyDocument: {
      Statement: Match.exact([{
        Action: "dynamodb:PutItem", Effect: "Allow", Resource: { "Fn::GetAtt": [table, "Arn"] },
      }]),
    },
  });
});
