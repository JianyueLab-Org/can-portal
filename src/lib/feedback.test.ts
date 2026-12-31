import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CASE_DRAFT,
  CASE_PUBLISHED,
  caseErrorKey,
  caseUpdate,
  hidesSubjects,
  isAdministrative,
  type FeedbackCase,
} from "./feedback";
import { LOCALES } from "./i18n";

function item(overrides: Partial<FeedbackCase> = {}): FeedbackCase {
  return {
    id: 7,
    code: "FB-2026-0007",
    title: "Title",
    summary: "Summary",
    result: "Result",
    status: CASE_PUBLISHED,
    publishedAt: "2026-12-01T00:00:00Z",
    createdAt: "2026-12-01T00:00:00Z",
    handlers: [{ username: "1000001", name: "Handler" }],
    subjects: [{ username: "1000002", name: null }],
    administrative: true,
    ...overrides,
  };
}

/** A case as an older can-api returns it. */
function legacyItem(): FeedbackCase {
  const legacy = item();
  delete legacy.administrative;
  return legacy;
}

describe("isAdministrative", () => {
  test("reads a missing field as false", () => {
    expect(isAdministrative(legacyItem())).toBe(false);
    expect(isAdministrative(item({ administrative: false }))).toBe(false);
    expect(isAdministrative(item())).toBe(true);
  });
});

describe("caseUpdate", () => {
  test("sends the whole case with its administrative flag", () => {
    expect(caseUpdate(item(), true)).toEqual({
      title: "Title",
      summary: "Summary",
      result: "Result",
      handlers: ["1000001"],
      subjects: ["1000002"],
      administrative: true,
      publish: true,
    });
  });

  test("sends administrative false for a case without the field", () => {
    expect(caseUpdate(legacyItem(), false)).toMatchObject({
      administrative: false,
      publish: false,
    });
  });
});

describe("hidesSubjects", () => {
  test("is true only for a published, non-administrative case with subjects", () => {
    expect(hidesSubjects(item({ administrative: false }))).toBe(true);
    expect(hidesSubjects(legacyItem())).toBe(true);
    expect(hidesSubjects(item())).toBe(false);
    expect(
      hidesSubjects(item({ administrative: false, status: CASE_DRAFT })),
    ).toBe(false);
    expect(hidesSubjects(item({ administrative: false, subjects: [] }))).toBe(
      false,
    );
  });
});

describe("caseErrorKey", () => {
  test("maps known codes and rejects the rest", () => {
    expect(caseErrorKey("notAnonymous")).toBe("errors.notAnonymous");
    expect(caseErrorKey("codeTaken")).toBe("errors.codeTaken");
    expect(caseErrorKey("toString")).toBeNull();
    expect(caseErrorKey(undefined)).toBeNull();
  });
});

/** 直接读 `language/*.json`：`getMessages` 会用 zh-cn 垫上缺的键。 */
function manage(locale: string): Record<string, unknown> {
  const path = join(import.meta.dir, "../../language", `${locale}.json`);
  return JSON.parse(readFileSync(path, "utf8")).feedback.manage;
}

function keys(value: unknown, prefix = ""): string[] {
  if (!value || typeof value !== "object") return [prefix];
  return Object.entries(value)
    .flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
    .sort();
}

describe("feedback.manage dictionary", () => {
  test("has the same keys in every locale", () => {
    const reference = keys(manage("zh-cn"));
    expect(reference).toContain("errors.notAnonymous");
    for (const locale of LOCALES) {
      expect(keys(manage(locale))).toEqual(reference);
    }
  });

  test("notAnonymous names the checkbox by its label", () => {
    for (const locale of LOCALES) {
      const messages = manage(locale) as {
        fields: { administrative: string };
        errors: { notAnonymous: string };
      };
      expect(messages.errors.notAnonymous).toContain(
        messages.fields.administrative,
      );
    }
  });
});
