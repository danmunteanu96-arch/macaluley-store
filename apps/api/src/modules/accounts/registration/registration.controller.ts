import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import { RegistrationDto } from './registration.dto';
import { RegistrationService } from './registration.service';

@Controller('accounts')
export class RegistrationController {
  constructor(private readonly service: RegistrationService) {}

  @Post()
  @HttpCode(202)
  @Header('Cache-Control', 'no-store')
  register(@Body() input: RegistrationDto) {
    return this.service.register(input);
  }
}
