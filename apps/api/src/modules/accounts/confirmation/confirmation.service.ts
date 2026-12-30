import type { ConfirmationInput, ConfirmationPort } from "./confirmation.contract";

export class ConfirmationService {
  constructor(private readonly accounts: ConfirmationPort) {}

  confirm({ email, code }: ConfirmationInput): Promise<void> {
    return this.accounts.confirm({ email: email.trim().toLowerCase(), code });
  }

  async resend(email: string): Promise<{ status: "accepted" }> {
    await this.accounts.resend(email.trim().toLowerCase());
    return { status: "accepted" };
  }
}
