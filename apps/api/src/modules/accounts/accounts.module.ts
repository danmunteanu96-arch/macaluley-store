import { Module, type DynamicModule } from "@nestjs/common";
import type { ConfirmationPort } from "./confirmation/confirmation.contract";
import { ConfirmationController } from "./confirmation/confirmation.controller";
import { ConfirmationService } from "./confirmation/confirmation.service";
import type { LoginPort } from "./login/login.contract";
import { LoginController, LOGIN_PORT } from "./login/login.controller";
import type { SignUpPort } from "./registration/registration.contract";
import { RegistrationController } from "./registration/registration.controller";
import { RegistrationService } from "./registration/registration.service";

@Module({})
export class AccountsModule {
  static register(signUp: SignUpPort, confirmation: ConfirmationPort, login: LoginPort): DynamicModule {
    return {
      module: AccountsModule,
      controllers: [RegistrationController, ConfirmationController, LoginController],
      providers: [
        { provide: LOGIN_PORT, useValue: login },
        { provide: RegistrationService, useValue: new RegistrationService(signUp) },
        { provide: ConfirmationService, useValue: new ConfirmationService(confirmation) },
      ],
    };
  }
}
