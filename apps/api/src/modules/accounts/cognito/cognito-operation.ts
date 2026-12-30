import { mapCognitoFailure, type CognitoOperation } from "./cognito-failures";

export async function runCognitoOperation(
  operation: Exclude<CognitoOperation, "login" | "refresh" | "logout">,
  send: (clientId: string) => Promise<unknown>,
  readClientId: () => Promise<string>,
): Promise<void> {
  await runCognitoRequest(operation, async () => send(await readClientId()));
}

export async function runCognitoRequest<T>(
  operation: CognitoOperation,
  send: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await send();
  } catch (providerError) {
    const failure = mapCognitoFailure(operation, providerError);
    if (failure) throw failure;
  }
}
