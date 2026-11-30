import { Controller, Get, Header } from "@nestjs/common";
import { describe, expect } from "vite-plus/test";
import { createAppTest } from "./helpers/test-app.ts";

// 模板没有业务路由，测试用这个控制器检查全局前缀、请求日志的字段与出错时的日志。
@Controller("fixture")
class FixtureController {
  @Get()
  @Header("Set-Cookie", "session=secret-session")
  get(): string {
    return "ok";
  }

  @Get("error")
  fail(): never {
    throw new Error("测试用的错误");
  }
}

const test = createAppTest({ controllers: [FixtureController] });

const TRACE_ID = /^[0-9a-f]{32}$/;

describe("路由", () => {
  test("控制器的路由在 /api 下", async ({ app }) => {
    expect((await app.inject({ method: "GET", url: "/api/fixture" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/fixture" })).statusCode).toBe(404);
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

  test("请求日志的 req 与 res 只有列出的字段，请求头与响应头中的凭据都不记", async ({
    app,
    logs,
  }) => {
    const response = await app.inject({
      method: "GET",
      url: "/api/fixture?page=2",
      headers: {
        authorization: "Bearer secret-token",
        cookie: "session=secret-cookie",
        "x-api-key": "secret-key",
        "user-agent": "test-agent",
      },
    });
    // 对照：响应确实带着 Set-Cookie。
    expect(response.headers["set-cookie"]).toBe("session=secret-session");
    const traceId = response.headers["x-trace-id"];
    const line = logs.lines.find((line) => line.traceId === traceId);

    expect(line?.req).toEqual({
      id: traceId,
      method: "GET",
      url: "/api/fixture?page=2",
      headers: { "user-agent": "test-agent" },
    });
    expect(line?.res).toEqual({ statusCode: 200 });
    expect(JSON.stringify(line)).not.toContain("secret");
  });

  test("抛出的错误不是 HttpException 时返回 500，ExceptionsHandler 的日志与请求日志带同一个 traceId", async ({
    app,
    logs,
  }) => {
    const response = await app.inject({ method: "GET", url: "/api/fixture/error" });
    expect(response.statusCode).toBe(500);
    const lines = logs.lines.filter((line) => line.traceId === response.headers["x-trace-id"]);

    expect(lines).toContainEqual(
      expect.objectContaining({
        level: "error",
        context: "ExceptionsHandler",
        error: expect.objectContaining({ message: "测试用的错误" }),
      }),
    );
    expect(lines).toContainEqual(
      expect.objectContaining({ level: "error", res: { statusCode: 500 } }),
    );
  });

  // 只有 5xx 与出错的请求记为 error；4xx 是客户端的错误，与 2xx 一样记为 log。
  test.for([
    ["/api/fixture", 200],
    ["/api/missing", 404],
  ] as const)("%s 返回 %i 时，请求日志记为 log 级别", async ([url, statusCode], { app, logs }) => {
    const response = await app.inject({ method: "GET", url });
    const line = logs.lines.find((line) => line.traceId === response.headers["x-trace-id"]);
    expect(line).toMatchObject({ level: "log", res: { statusCode } });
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
