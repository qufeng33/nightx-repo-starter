import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";

import { UsersModule } from "#/modules/users/users.module.ts";

import { AuthController } from "./auth.controller.ts";
import { AuthService } from "./auth.service.ts";
import { AuthStore } from "./auth.store.ts";
import { CredentialsService } from "./credentials.service.ts";
import { InitialAdminService } from "./initial-admin.service.ts";
import { JwtAuth } from "./jwt-auth.provider.ts";
import { MeController } from "./me.controller.ts";

// 认证库的 AuthenticationModule 与全局守卫在 app.module.ts 中注册；JwtAuth 与 AuthStore 在构造函数中
// 向认证库登记自己。
@Module({
  imports: [ConfigModule, UsersModule],
  controllers: [AuthController, MeController],
  providers: [JwtAuth, AuthStore, AuthService, CredentialsService, InitialAdminService],
})
export class AuthModule {}
