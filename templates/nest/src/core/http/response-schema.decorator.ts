import { SerializeOptions } from "@nestjs/common";
import type { StandardSchemaV1 } from "@standard-schema/spec";

type Awaitable<T> = T | Promise<T>;

/**
 * 处理方法返回值的结构，见 README 的「响应的字段」。运行时同 `@SerializeOptions({ schema })`：全局的
 * `StandardSchemaSerializerInterceptor` 按结构裁剪响应，返回数组时分别裁剪每个元素。编译时检查返回类型：
 * - 返回值或数组的每个元素不能赋给结构的输入类型时，装饰器处报错 TS1241。
 * - 结构的输入类型是数组时，参数处报错：拦截器把结构分别用于每个元素，数组的结构在运行时校验失败。
 */
export function ResponseSchema<S extends StandardSchemaV1>(
  schema: StandardSchemaV1.InferInput<S> extends readonly unknown[] ? never : S,
) {
  type Input = StandardSchemaV1.InferInput<S>;
  return <T extends (...args: never[]) => Awaitable<Input | readonly Input[]>>(
    target: object,
    key: string | symbol,
    descriptor: TypedPropertyDescriptor<T>,
  ): void => {
    SerializeOptions({ schema })(target, key, descriptor);
  };
}
