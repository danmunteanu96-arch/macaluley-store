import type { RegistrationInput, SignUpPort } from "./registration.contract";
import { AccountAlreadyExists } from "./registration.errors";

export class RegistrationService {
  constructor(private readonly accounts: SignUpPort) {}

  async register(input: RegistrationInput): Promise<{ status: "accepted" }> {
    try {
      await this.accounts.signUp({
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        password: input.password,
      });
    } catch (error) {
      if (!(error instanceof AccountAlreadyExists)) throw error;
    }
    return { status: "accepted" };
  }
}
