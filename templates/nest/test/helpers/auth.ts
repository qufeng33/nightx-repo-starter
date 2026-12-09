import type { TokenPair } from "@nestjs/authentication";
import type { NestNodeApplication } from "@nestjs/platform-node";

/** 带访问令牌的请求头。 */
export function bearer(accessToken: string): { authorization: string } {
  return { authorization: `Bearer ${accessToken}` };
}

/** 以用户名与密码请求 `POST /api/auth/token`，返回响应。 */
export function requestToken(app: NestNodeApplication, username: string, password: string) {
  return app.inject({ method: "POST", url: "/api/auth/token", payload: { username, password } });
}

/** 经令牌接口登录，返回签发的令牌。登录失败时抛出。 */
export async function signIn(
  app: NestNodeApplication,
  username: string,
  password: string,
): Promise<TokenPair> {
  const response = await requestToken(app, username, password);
  if (response.statusCode !== 200) {
    throw new Error(`登录失败：${response.statusCode} ${response.body}`);
  }
  return response.json<TokenPair>();
}

/** 带访问令牌请求 `GET /api/me`，返回响应。 */
export function me(app: NestNodeApplication, accessToken: string) {
  return app.inject({ method: "GET", url: "/api/me", headers: bearer(accessToken) });
}
