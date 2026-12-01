// zod 的校验消息用中文，与界面语言一致。z.config() 是进程级的全局设置，导入本文件即生效：
// main.ts 与 migrate.ts 最先导入它，测试由 vite.config.ts 的 test.setupFiles 在每个测试文件之前导入。
import { z } from "zod";

z.config(z.locales.zhCN());
