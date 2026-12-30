import { mapCognitoFailure, type CognitoOperation } from "./cognito-failures";

export async function runCognitoOperation(
  operation: CognitoOperation,
  send: (clientId: string) => Promise<unknown>,
  readClientId: () => Promise<string>,
): Promise<void> {
  try {
    await send(await readClientId());
  } catch (providerError) {
    const failure = mapCognitoFailure(operation, providerError);
    if (failure) throw failure;
  }
}
