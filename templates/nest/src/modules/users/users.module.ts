import { Module } from "@nestjs/common";

import { UsersRepository } from "./users.repository.ts";
import { UsersService } from "./users.service.ts";

// 只导出服务：仓库只在本模块中使用，见 README 的「目录结构」。
@Module({
  providers: [UsersRepository, UsersService],
  exports: [UsersService],
})
export class UsersModule {}
