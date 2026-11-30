import { Logger } from "@nestjs/common";
import { expect } from "vite-plus/test";
import { createAppTest } from "./helpers/test-app.ts";

// 默认级别 log 不输出 debug。调低到 debug，检查 LOG_LEVEL 经配置到达 pino。
const test = createAppTest({ environment: { LOG_LEVEL: "debug" } });

// 用到 app 夹具，应用才会初始化，new Logger() 的日志才经 pino 写进 logs。
test("LOG_LEVEL=debug 时输出 debug 日志，不输出 verbose 日志", ({ app: _app, logs }) => {
  const logger = new Logger("LogLevelTest");
  logger.verbose("verbose 日志");
  logger.debug("debug 日志");

  const lines = logs.lines.filter((line) => line.context === "LogLevelTest");
  expect(lines.map((line) => line.level)).toEqual(["debug"]);
});
