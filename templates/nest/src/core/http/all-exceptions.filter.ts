import { type ArgumentsHost, Catch, HttpException, Logger } from "@nestjs/common";
import { BaseExceptionFilter } from "@nestjs/core";
import type { NodeRequest } from "@nestjs/platform-node";
import { ClsService } from "nestjs-cls";

import { shouldLogRequest } from "#/core/logging/logging.config.ts";

/**
 * 全局异常过滤器，捕获所有异常。响应由 Nest 内置的过滤器发出；请求在 pino-http 之前被拒绝时另记一条日志。
 * HTTP 异常的处理都写在这里，不另加捕获 `HttpException` 或全部异常的全局过滤器：另加的会先于它匹配，这条日志就不再记录。
 */
@Catch()
export class AllExceptionsFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly cls: ClsService) {
    super();
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    super.catch(exception, host);
    if (exception instanceof HttpException) {
      this.logRejectionBeforeHandling(exception, host.switchToHttp().getRequest<NodeRequest>());
    }
  }

  /**
   * 在 pino-http 之前被拒绝的请求（如请求体被解析器拒绝）没有请求日志，而内置的过滤器不记 `HttpException`，所以在这里
   * 记一条。pino-http 处理请求时在请求上挂 `req.log`，没有它说明请求在 pino-http 之前就结束了；按错误的形状判断会把
   * 业务代码抛出的同形错误也算进来。只记请求日志也会记的请求（`shouldLogRequest()`）。不记错误消息与原始错误：
   * 解析失败的消息可能含请求体的开头，原始错误带完整的请求体。
   */
  private logRejectionBeforeHandling(exception: HttpException, request: NodeRequest): void {
    if (!shouldLogRequest(this.cls) || Object.hasOwn(request, "log")) {
      return;
    }
    this.logger.log("请求在处理前被拒绝", {
      method: request.method,
      url: request.originalUrl,
      statusCode: exception.getStatus(),
      type: errorType(exception.cause),
    });
  }
}

/** body-parser 约定用 `type` 区分错误原因，NodeAdapter 的请求体解析器沿用它，如 `entity.parse.failed`、`entity.too.large`。 */
function errorType(cause: unknown): string | undefined {
  if (typeof cause === "object" && cause !== null && "type" in cause) {
    return typeof cause.type === "string" ? cause.type : undefined;
  }
  return undefined;
}
