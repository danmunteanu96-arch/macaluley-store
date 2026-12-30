import { Module, type DynamicModule } from "@nestjs/common";
import type { ConfirmationPort } from "./confirmation/confirmation.contract";
import { ConfirmationController } from "./confirmation/confirmation.controller";
import { ConfirmationService } from "./confirmation/confirmation.service";
import type { SignUpPort } from "./registration/registration.contract";
import { RegistrationController } from "./registration/registration.controller";
import { RegistrationService } from "./registration/registration.service";

@Module({})
export class AccountsModule {
  static register(signUp: SignUpPort, confirmation: ConfirmationPort): DynamicModule {
    return {
      module: AccountsModule,
      controllers: [RegistrationController, ConfirmationController],
      providers: [
        { provide: RegistrationService, useValue: new RegistrationService(signUp) },
        { provide: ConfirmationService, useValue: new ConfirmationService(confirmation) },
      ],
    };
  }
}
