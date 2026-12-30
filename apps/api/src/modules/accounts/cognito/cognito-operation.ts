import { mapCognitoFailure, type CognitoOperation } from "./cognito-failures";

export async function runCognitoOperation(
  operation: Exclude<CognitoOperation, "login" | "refresh">,
  send: (clientId: string) => Promise<unknown>,
  readClientId: () => Promise<string>,
): Promise<void> {
  await runCognitoRequest(operation, send, readClientId);
}

export async function runCognitoRequest<T>(
  operation: CognitoOperation,
  send: (clientId: string) => Promise<T>,
  readClientId: () => Promise<string>,
): Promise<T | undefined> {
  try {
    return await send(await readClientId());
  } catch (providerError) {
    const failure = mapCognitoFailure(operation, providerError);
    if (failure) throw failure;
  }
}
