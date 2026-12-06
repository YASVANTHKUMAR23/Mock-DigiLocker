import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { InteractionController } from './interaction.controller';

@Module({
  imports: [UsersModule],
  controllers: [InteractionController],
})
export class InteractionModule {}
