import { Module, type DynamicModule } from "@nestjs/common";
import type { ConfirmationPort } from "./confirmation/confirmation.contract";
import { ConfirmationController } from "./confirmation/confirmation.controller";
import { ConfirmationService } from "./confirmation/confirmation.service";
import { ProfileController } from "./profile/profile.controller";
import { ProfileService } from "./profile/profile.service";
import type { SignUpPort } from "./registration/registration.contract";
import { RegistrationController } from "./registration/registration.controller";
import { RegistrationService } from "./registration/registration.service";

@Module({})
export class AccountsModule {
  static register(
    signUp: SignUpPort,
    confirmation: ConfirmationPort,
    profiles: Pick<ProfileService, "getOwnProfile">,
  ): DynamicModule {
    return {
      module: AccountsModule,
      controllers: [RegistrationController, ConfirmationController, ProfileController],
      providers: [
        { provide: RegistrationService, useValue: new RegistrationService(signUp) },
        { provide: ConfirmationService, useValue: new ConfirmationService(confirmation) },
        { provide: ProfileService, useValue: profiles },
      ],
    };
  }
}
