import { Module, type DynamicModule } from "@nestjs/common";
import type { ConfirmationPort } from "./confirmation/confirmation.contract";
import { ConfirmationController } from "./confirmation/confirmation.controller";
import { ConfirmationService } from "./confirmation/confirmation.service";
import type { LoginPort } from "./login/login.contract";
import { LoginController, LOGIN_PORT } from "./login/login.controller";
import type { LogoutPort } from "./logout/logout.contract";
import { LogoutController, LOGOUT_PORT } from "./logout/logout.controller";
import { MeController, ME_SERVICE } from "./me/me.controller";
import type { MeService } from "./me/me.service";
import type { PasswordResetPort } from "./password-reset/password-reset.contract";
import { PasswordResetController, PASSWORD_RESET_PORT } from "./password-reset/password-reset.controller";
import type { SignUpPort } from "./registration/registration.contract";
import { RegistrationController } from "./registration/registration.controller";
import { RegistrationService } from "./registration/registration.service";
import type { SessionRefreshPort } from "./session-refresh/session-refresh.contract";
import { SessionRefreshController, SESSION_REFRESH_PORT } from "./session-refresh/session-refresh.controller";

export type AccountAuth = SignUpPort & ConfirmationPort & LoginPort & SessionRefreshPort & LogoutPort & PasswordResetPort;

@Module({})
export class AccountsModule {
  static register(auth: AccountAuth, me?: MeService): DynamicModule {
    return {
      module: AccountsModule,
      controllers: [
        RegistrationController, ConfirmationController, LoginController, SessionRefreshController, LogoutController,
        PasswordResetController, ...(me ? [MeController] : []),
      ],
      providers: [
        ...(me ? [{ provide: ME_SERVICE, useValue: me }] : []),
        { provide: PASSWORD_RESET_PORT, useValue: auth },
        { provide: LOGOUT_PORT, useValue: auth },
        { provide: SESSION_REFRESH_PORT, useValue: auth },
        { provide: LOGIN_PORT, useValue: auth },
        { provide: RegistrationService, useValue: new RegistrationService(auth) },
        { provide: ConfirmationService, useValue: new ConfirmationService(auth) },
      ],
    };
  }
}
