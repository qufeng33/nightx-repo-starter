import { Controller, Get } from "@nestjs/common";
import { describe, expect } from "vite-plus/test";
import { createAppTest } from "./helpers/test-app.ts";

// 模板没有业务路由，用它检查控制器的路径带上全局前缀。
@Controller("prefixed")
class PrefixedController {
  @Get()
  get(): string {
    return "ok";
  }
}

const test = createAppTest({ controllers: [PrefixedController] });

const TRACE_ID = /^[0-9a-f]{32}$/;

describe("路由", () => {
  test("控制器的路由在 /api 下", async ({ app }) => {
    expect((await app.inject({ method: "GET", url: "/api/prefixed" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/prefixed" })).statusCode).toBe(404);
  });

  test("/api 与探针以外的路径没有追踪 id，也不记请求日志", async ({ app, logs }) => {
    const response = await app.inject({ method: "GET", url: "/outside-api" });
    expect(response.statusCode).toBe(404);
    expect(response.headers["x-trace-id"]).toBeUndefined();
    expect(logs.requestUrls).not.toContain("/outside-api");
  });
});

describe("请求上下文与请求日志", () => {
  test("响应头 X-Trace-Id 与请求日志的 traceId 相同，不沿用客户端传来的值", async ({
    app,
    logs,
  }) => {
    const clientTraceId = "0".repeat(32);
    const response = await app.inject({
      method: "GET",
      url: "/api/missing",
      headers: { "x-trace-id": clientTraceId },
    });
    const traceId = response.headers["x-trace-id"];

    expect(traceId).toMatch(TRACE_ID);
    expect(traceId).not.toBe(clientTraceId);
    expect(logs.lines.find((line) => line.traceId === traceId)).toMatchObject({
      req: { url: "/api/missing" },
      res: { statusCode: 404 },
    });
  });

  // app.inject() 的请求来自 127.0.0.1。只信任回环地址时取到的是 10.0.0.2，信任所有来源才取到最左边的地址。
  test("日志的 clientIp 取 X-Forwarded-For 中最左边的地址", async ({ app, logs }) => {
    const response = await app.inject({
      method: "GET",
      url: "/api/missing",
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.2" },
    });
    const line = logs.lines.find((line) => line.traceId === response.headers["x-trace-id"]);
    expect(line?.clientIp).toBe("203.0.113.7");
  });

  test("日志中隐藏 Authorization 与 Cookie 请求头", async ({ app, logs }) => {
    const response = await app.inject({
      method: "GET",
      url: "/api/missing",
      headers: { authorization: "Bearer secret-token", cookie: "session=secret-session" },
    });
    const line = logs.lines.find((line) => line.traceId === response.headers["x-trace-id"]);
    expect(line).toMatchObject({
      req: { headers: { authorization: "[已隐藏]", cookie: "[已隐藏]" } },
    });
    expect(JSON.stringify(line)).not.toMatch(/secret-token|secret-session/);
  });

  // 上下文中间件挂在请求体解析器之前；挂到模块里时，解析失败的请求没有追踪 id。
  // pino-http 由模块注册，在解析器之后执行，解析失败的请求没有请求日志，README 写明了这一点。
  test("请求体的 JSON 无效、返回 400 时仍有 X-Trace-Id，没有请求日志", async ({ app, logs }) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/invalid-body",
      headers: { "content-type": "application/json" },
      payload: '{"oops"',
    });
    expect(response.statusCode).toBe(400);
    expect(response.headers["x-trace-id"]).toMatch(TRACE_ID);
    expect(logs.requestUrls).not.toContain("/api/invalid-body");
  });
});
