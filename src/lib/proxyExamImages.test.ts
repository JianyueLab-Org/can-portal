import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createContext } from "astro/middleware";
import { DELETE, GET, lookup, POST } from "../pages/api/v1/[...path]";
import { CAN_API_ORIGIN, origin } from "./config";

/** 删考题图片：只有这一条路径、DELETE、恰好一个 `key`。 */
const PATH = "super/exam/images";
const KEY = "exam/2026/12/AAAAAAAAAAAAAAAAAAAA_-.png";

let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, "fetch">>;
beforeEach(() => {
  fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async () =>
    Response.json({ data: { deleted: true } })) as unknown as typeof fetch);
});
afterEach(() => fetchSpy.mockRestore());

function call(
  search: string,
  { method = "DELETE", from = origin() as string | null } = {},
) {
  const headers = new Headers({ cookie: "can_session=member" });
  if (from !== null) headers.set("origin", from);
  const handler = { DELETE, GET, POST }[method]!;
  return handler(
    createContext({
      request: new Request(`${origin()}/api/v1/${PATH}${search}`, {
        method,
        headers,
      }),
      params: { path: PATH },
      defaultLocale: "zh-cn",
    }),
  );
}

describe("删考题图片", () => {
  test("转发 DELETE，带上 key 和会话", async () => {
    const response = await call(`?key=${encodeURIComponent(KEY)}`);
    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [target, init] = fetchSpy.mock.calls[0]!;
    const url = new URL(String(target));
    expect(url.origin + url.pathname).toBe(`${CAN_API_ORIGIN}/api/v1/${PATH}`);
    expect([...url.searchParams]).toEqual([["key", KEY]]);
    expect(init?.method).toBe("DELETE");
    expect(new Headers(init?.headers).get("cookie")).toBe("can_session=member");
  });

  test("等 can-api 35 秒，其余接口仍是 15 秒", async () => {
    const timeout = spyOn(AbortSignal, "timeout");
    try {
      await call("?key=a");
      expect(timeout.mock.calls).toEqual([[35_000]]);
      timeout.mockClear();
      await GET(
        createContext({
          request: new Request(`${origin()}/api/v1/super/audit`),
          params: { path: "super/audit" },
          defaultLocale: "zh-cn",
        }),
      );
      expect(timeout.mock.calls).toEqual([[15_000]]);
    } finally {
      timeout.mockRestore();
    }
  });

  test.each(["", "?key=", "?key=a&key=b", "?key=a&force=1", "?force=1"])(
    "查询串 %p 不转发",
    async (search) => {
      const response = await call(search);
      expect(response.status).toBe(400);
      expect((await response.json()).error).toBe("invalid_request");
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  test.each([null, "null", "https://evil.example"])(
    "Origin %p 不转发",
    async (from) => {
      const response = await call("?key=a", { from });
      expect(response.status).toBe(403);
      expect((await response.json()).error).toBe("bad_origin");
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  test.each(["GET", "POST"])("%s 不转发", async (method) => {
    const response = await call("?key=a", { method });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("DELETE");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test.each([
    "super/exam",
    "super/exam/images/",
    "super/exam/images/1",
    "super/exam/image",
    "super/exam/papers",
    "super/exam/../roster",
  ])("%s 不在名单上", (path) => {
    expect(lookup(path)).toBeUndefined();
  });
});
