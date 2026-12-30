import { GetParameterCommand, type GetParameterCommandOutput } from "@aws-sdk/client-ssm";

interface ParameterClient {
  send(command: GetParameterCommand): Promise<GetParameterCommandOutput>;
}

export function createCognitoClientIdReader(ssm: ParameterClient, parameterName: string): () => Promise<string> {
  let clientId: string | undefined;
  let pending: Promise<string> | undefined;

  // Share successful reads within a warm Lambda; failed reads may be retried.
  return async () => clientId ?? (pending ??= ssm
    .send(new GetParameterCommand({ Name: parameterName }))
    .then(({ Parameter }) => {
      if (!Parameter?.Value) throw new Error("Cognito client configuration is missing");
      clientId = Parameter.Value;
      return clientId;
    })
    .finally(() => { pending = undefined; }));
}
