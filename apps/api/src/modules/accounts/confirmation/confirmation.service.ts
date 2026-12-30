import type { ConfirmationInput, ConfirmationPort } from "./confirmation.contract";
import { ConfirmationError } from "./confirmation.errors";

export class ConfirmationService {
  constructor(private readonly accounts: ConfirmationPort) {}

  confirm({ email, code }: ConfirmationInput): Promise<void> {
    return this.accounts.confirm({ email: email.trim().toLowerCase(), code });
  }

  async resend(email: string): Promise<{ status: "accepted" }> {
    try {
      await this.accounts.resend(email.trim().toLowerCase());
    } catch (error) {
      if (!(error instanceof ConfirmationError && error.reason === "resend_not_available")) throw error;
    }
    return { status: "accepted" };
  }
}
