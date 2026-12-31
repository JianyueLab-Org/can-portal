/**
 * The feedback disclosure board: what a case must contain before it can be
 * published, and how its public reference is spelled.
 *
 * Browser-safe and shared, so the form explains the same rules the API
 * enforces — the pattern `@/lib/activities`, `@/lib/flightplan` and
 * `@/lib/rewards` already follow.
 */

export const CASE_DRAFT = 0;
export const CASE_PUBLISHED = 1;

export const CASE_STATUS: Record<number, string> = {
  [CASE_DRAFT]: "draft",
  [CASE_PUBLISHED]: "published",
};

export const LIMITS = {
  title: 160,
  summary: 2000,
  result: 2000,
  /** More than this on one case and it is a list, not a decision. */
  handlers: 10,
  /**
   * 被反馈人员. Unlike the handlers this may legitimately be empty — a case
   * about a process is about nobody — so the cap is the only rule here.
   */
  subjects: 10,
} as const;

/**
 * 案件编号（`FB-2026-0007`）不在这里发。
 *
 * 这里原本有一对 `formatCaseCode`／`parseCaseSequence`，写好了却从来没有人调
 * 用 —— 表单里没有编号这一栏，而 can-api 把 `code` 当必填，于是「新建案件」
 * 从上线那天起每一次都是 400，这块板子没能建成过一条案件。
 *
 * 补法是把发号交给 can-api，不是把这两个函数接上：`feedbackCase.code` 是唯一
 * 键，而按序号发号要先知道今年最大的那个是几 —— 浏览器只能照着自己手上那份
 * 列表猜，两个 SUP 同时新建就撞号。约束在哪边，发号就该在哪边，而且要在同一
 * 个事务里。格式因此也只写在那边一处。
 */

export interface CaseInput {
  title: string;
  summary: string;
  result: string;
  handlers: string[];
  /**
   * 被反馈人员 —— the members the outcome is about, plural since one incident
   * routinely involves more than one. `feedbackSubject` in can-api; it used to
   * be a single column there and a single field here.
   */
  subjects: string[];
  /**
   * 已形成行政处理结果。为假时公示页不显示被反馈人员，can-api 也不接受写明其身份的
   * 正文（`notAnonymous`）。
   */
  administrative: boolean;
}

export interface CasePerson {
  username: string;
  name: string | null;
}

export interface FeedbackCase {
  id: number;
  code: string;
  title: string;
  summary: string;
  result: string;
  status: number;
  publishedAt: string | null;
  createdAt: string;
  handlers: CasePerson[];
  subjects: CasePerson[];
  /** 旧版 can-api 不返回，经 `isAdministrative` 读。 */
  administrative?: boolean;
}

export function isAdministrative(
  item: Pick<FeedbackCase, "administrative">,
): boolean {
  return item.administrative === true;
}

/** 已公示、有被反馈人员、但公示页不显示他们。和公开接口的 `anonymized` 同义。 */
export function hidesSubjects(item: FeedbackCase): boolean {
  return (
    item.status === CASE_PUBLISHED &&
    !isAdministrative(item) &&
    item.subjects.length > 0
  );
}

/** 列表上公示、撤下时的 PATCH 正文。PATCH 整条替换，所以每个字段都要带上。 */
export function caseUpdate(
  item: FeedbackCase,
  publish: boolean,
): CaseInput & { publish: boolean } {
  return {
    title: item.title,
    summary: item.summary,
    result: item.result,
    handlers: item.handlers.map((p) => p.username),
    subjects: item.subjects.map((p) => p.username),
    administrative: isAdministrative(item),
    publish,
  };
}

/** can-api 的错误代码 → `feedback.manage` 下的文案键。 */
const CASE_ERRORS: Record<string, string> = {
  incomplete: "errors.incomplete",
  titleTooLong: "errors.titleLength",
  codeTaken: "errors.codeTaken",
  notFound: "errors.notFound",
  notAnonymous: "errors.notAnonymous",
};

export function caseErrorKey(code: unknown): string | null {
  return typeof code === "string" && Object.hasOwn(CASE_ERRORS, code)
    ? CASE_ERRORS[code]
    : null;
}

export type CaseErrors = Partial<Record<keyof CaseInput, string>>;

/**
 * Validate a case. Error values are i18n keys under `feedback.manage.errors`.
 *
 * A handler is required even for a draft: a decision nobody is named against
 * is exactly what this board exists to stop.
 */
export function validateCase(input: CaseInput): CaseErrors {
  const errors: CaseErrors = {};

  const title = input.title.trim();
  if (!title) errors.title = "titleRequired";
  else if (title.length > LIMITS.title) errors.title = "titleLength";

  const summary = input.summary.trim();
  if (!summary) errors.summary = "summaryRequired";
  else if (summary.length > LIMITS.summary) errors.summary = "summaryLength";

  const result = input.result.trim();
  if (!result) errors.result = "resultRequired";
  else if (result.length > LIMITS.result) errors.result = "resultLength";

  if (!input.handlers.length) errors.handlers = "handlerRequired";
  else if (input.handlers.length > LIMITS.handlers)
    errors.handlers = "handlerCount";

  // No required check on purpose: naming nobody is a real answer here.
  if (input.subjects.length > LIMITS.subjects) errors.subjects = "subjectCount";

  return errors;
}

export function hasErrors(errors: CaseErrors): boolean {
  return Object.keys(errors).length > 0;
}
