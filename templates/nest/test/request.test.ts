import { Public } from "@nestjs/authentication";
import { BadRequestException, Body, Controller, Get, Header, Post, Query } from "@nestjs/common";
import { describe, expect, vi } from "vite-plus/test";
import { z } from "zod";

import { ResponseSchema } from "#/core/http/response-schema.decorator.ts";

import { test } from "./helpers/test-app.ts";

const echoSchema = z.object({ name: z.string() });

// 测试用这个控制器检查全局前缀、请求校验、响应的字段、请求日志的字段与出错时的日志。不要求登录，请求不必带令牌。
@Public()
@Controller("fixture")
class FixtureController {
  @Post("echo")
  echo(
    @Body({ schema: echoSchema }) body: z.infer<typeof echoSchema>,
    @Query("page", { schema: z.coerce.number() }) page: number,
  ): { body: z.infer<typeof echoSchema>; page: number } {
    return { body, page };
  }

  @Get("list")
  @ResponseSchema(echoSchema)
  list(): { name: string; extra: string }[] {
    return [
      { name: "一", extra: "未声明" },
      { name: "二", extra: "未声明" },
    ];
  }

  @Get()
  @Header("Set-Cookie", "session=secret-session")
  get(): string {
    return "ok";
  }

  @Get("error")
  fail(): never {
    throw new Error("测试用的错误");
  }

  // 原因与请求体解析器的错误同形，带字符串 type。
  @Get("rejected")
  reject(): never {
    throw new BadRequestException("测试用的业务错误", {
      cause: Object.assign(new Error("测试用的原因"), { type: "business.validation" }),
    });
  }
}

// 返回数组时传入单个元素的结构，如上面的 list()；传入数组的结构时编译失败。
// @ts-expect-error -- 拦截器把结构分别用于每个元素，数组的结构在运行时校验失败
ResponseSchema(z.array(echoSchema));

// 处理方法的返回值或数组的元素不能赋给结构的输入类型时编译失败。
// @ts-expect-error -- 返回值缺少结构中的 name
ResponseSchema(echoSchema)({}, "one", { value: () => ({ title: "一" }) });
// @ts-expect-error -- 数组的元素缺少结构中的 name
ResponseSchema(echoSchema)({}, "many", { value: () => [{ title: "一" }] });

test.override("controllers", [FixtureController]);

/** 追踪 id 是 UUID v7。 */
const TRACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("路由", () => {
  test("控制器的路由在 /api 下", async ({ app }) => {
    const inside = await app.inject({ method: "GET", url: "/api/fixture" });
    expect(inside.statusCode, inside.body).toBe(200);
    const outside = await app.inject({ method: "GET", url: "/fixture" });
    expect(outside.statusCode, outside.body).toBe(404);
  });

  test("/api 与探针以外的路径没有追踪 id，也不记请求日志", async ({ app, logs }) => {
    const response = await app.inject({ method: "GET", url: "/outside-api" });
    expect(response.statusCode, response.body).toBe(404);
    expect(response.headers["x-trace-id"]).toBeUndefined();
    expect(logs.requestUrls).not.toContain("/outside-api");
  });

  // 请求体解析器对所有路径生效，/api 以外的路径同样返回 400；没有上下文，AllExceptionsFilter 不记。
  test("/api 以外的路径请求体无法解析时，也不记日志", async ({ app, logs }) => {
    const response = await app.inject({
      method: "POST",
      url: "/outside-api",
      headers: { "content-type": "application/json" },
      payload: '{"oops"',
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(logs.lines).toEqual([]);
  });
});

describe("请求校验", () => {
  // 参数装饰器只记下结构，没有全局管道时请求照样进入处理器。
  test("请求体不符合结构时返回 400，消息以出错属性的路径开头", async ({ app }) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/fixture/echo?page=1",
      payload: {},
    });
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json()).toMatchObject({ message: [expect.stringMatching(/^name: /)] });
  });

  test("处理器收到结构的输出：去掉未声明的属性，查询参数转为数字", async ({ app }) => {
    const response = await app.inject({
      method: "POST",
      url: "/api/fixture/echo?page=2",
      payload: { name: "示例", extra: "未声明" },
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json()).toEqual({ body: { name: "示例" }, page: 2 });
  });
});

describe("响应的字段", () => {
  test("返回数组时结构分别用于每个元素", async ({ app }) => {
    const response = await app.inject({ method: "GET", url: "/api/fixture/list" });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual([{ name: "一" }, { name: "二" }]);
  });
});

describe("请求上下文与请求日志", () => {
  test("响应头 X-Trace-Id 与请求日志的 traceId 相同，不沿用客户端传来的值", async ({
    app,
    logs,
  }) => {
    // 格式合法的 UUID v7（RFC 9562 的示例值）：服务端沿用它时格式断言照样通过，靠 not.toBe 发现。
    const clientTraceId = "017f22e2-79b0-7cc3-98c4-dc0c0c07398f";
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

  // 冻结 Date 使全部请求落在同一毫秒，顺序只能来自 uuid 的计数器。中间件直接把 v7 交给 idGenerator 时，
  // v7 收到请求对象就改用随机数，这条用例失败。
  test("同一毫秒内的请求，追踪 id 按请求的先后递增", async ({ app, onTestFinished }) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-01T00:00:00Z") });
    onTestFinished(() => {
      vi.useRealTimers();
    });

    const traceIds: string[] = [];
    for (let index = 0; index < 20; index++) {
      const response = await app.inject({ method: "GET", url: "/api/missing" });
      traceIds.push(String(response.headers["x-trace-id"]));
    }

    // 小写十六进制与位置固定的连字符，字符串顺序即生成顺序。
    expect(traceIds).toEqual(traceIds.toSorted());
    expect(new Set(traceIds).size).toBe(traceIds.length);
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

  test("抛出的错误不是 HttpException 时返回 500，ExceptionsHandler 的日志带 req，traceId 与请求日志相同", async ({
    app,
    logs,
  }) => {
    const response = await app.inject({ method: "GET", url: "/api/fixture/error" });
    expect(response.statusCode, response.body).toBe(500);
    const lines = logs.lines.filter((line) => line.traceId === response.headers["x-trace-id"]);

    expect(lines).toContainEqual(
      expect.objectContaining({
        level: "error",
        context: "ExceptionsHandler",
        error: expect.objectContaining({ message: "测试用的错误" }),
        req: expect.objectContaining({ url: "/api/fixture/error" }),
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

  // 上下文中间件挂在请求体解析器之前；挂到模块里时，解析失败的请求没有追踪 id。pino-http 在解析器之后执行，
  // 这类请求只有 AllExceptionsFilter 记的一条日志。JSON 语法错误（400）与 http-errors 风格的错误（如 413）在
  // NodeAdapter 中经不同的分支转成 HttpException，各取一例。请求体以非法字符开头时，解析器的错误消息带上
  // 请求体的前 20 个字符，借此检查日志不含请求体。
  test.for([
    { statusCode: 400, type: "entity.parse.failed", payload: "secret-request-body" },
    {
      statusCode: 413,
      type: "entity.too.large",
      payload: JSON.stringify({ secret: "x".repeat(100 * 1024) }),
    },
  ])(
    "请求体被解析器拒绝、返回 $statusCode 时仍有 X-Trace-Id，日志只有 AllExceptionsFilter 的一条，不含请求体",
    async ({ statusCode, type, payload }, { app, logs }) => {
      const response = await app.inject({
        method: "POST",
        url: "/api/invalid-body?page=2",
        headers: { "content-type": "application/json" },
        payload,
      });
      const traceId = response.headers["x-trace-id"];
      expect(response.statusCode, response.body).toBe(statusCode);
      expect(traceId).toMatch(TRACE_ID);

      const lines = logs.lines;
      expect(lines).toEqual([
        expect.objectContaining({
          level: "log",
          context: "AllExceptionsFilter",
          message: "请求在处理前被拒绝",
          traceId,
          clientIp: "127.0.0.1",
          params: { method: "POST", url: "/api/invalid-body?page=2", statusCode, type },
        }),
      ]);
      expect(lines[0]).not.toHaveProperty("req");
      expect(lines[0]).not.toHaveProperty("error");
      expect(JSON.stringify(lines)).not.toContain("secret");
    },
  );

  // 控制器在 pino-http 之后执行，抛出的异常已有请求日志；原因带 type 时也不能当作在处理前被拒绝。
  test("控制器抛出的 HttpException 只有请求日志，原因带 type 时也一样", async ({ app, logs }) => {
    const response = await app.inject({ method: "GET", url: "/api/fixture/rejected" });
    expect(response.statusCode, response.body).toBe(400);
    expect(logs.lines).toEqual([
      expect.objectContaining({ level: "log", res: { statusCode: 400 } }),
    ]);
  });
});
