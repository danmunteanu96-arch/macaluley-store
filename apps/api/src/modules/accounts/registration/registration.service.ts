import type { RegistrationInput, SignUpPort } from "./registration.contract";

export class RegistrationService {
  constructor(private readonly accounts: SignUpPort) {}

  async register(input: RegistrationInput): Promise<{ status: "accepted" }> {
    await this.accounts.signUp({
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      password: input.password,
    });
    return { status: "accepted" };
  }
}
