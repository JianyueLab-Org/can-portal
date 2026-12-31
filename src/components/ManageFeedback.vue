<script setup lang="ts">
/**
 * The feedback disclosure board, staff side.
 *
 * A case names two different sets of people on purpose: the members the result
 * concerns (被反馈人员) and the staff who decided it. Both are picked from the
 * member list rather than typed, so the board cannot end up quoting an CAN ID
 * that belongs to nobody, and both are plural — one incident routinely
 * involves more than one member on either side.
 *
 * Which is why there is one picker component's worth of state and markup for
 * both, keyed by side: they were two near-identical blocks while the subject
 * was singular, and the copy that would have followed is what drifts.
 *
 * Publishing is a separate step from saving. A case is drafted, read back, and
 * only then put on a page the whole network can see.
 */
import { computed, onMounted, ref } from "vue";
import { createTranslator } from "@/lib/i18n";
import {
  CASE_DRAFT,
  CASE_PUBLISHED,
  CASE_STATUS,
  LIMITS,
  caseErrorKey,
  caseUpdate,
  hasErrors,
  hidesSubjects,
  isAdministrative,
  validateCase,
  type CaseErrors,
  type CasePerson as Person,
  type FeedbackCase,
} from "@/lib/feedback";
import {
  AlertBox,
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  Icon,
  Input,
  PageHeader,
  Textarea,
} from "@jianyuelab-org/can-ui";
import { apiFetch, unwrapList } from "@/lib/canApi";

const props = defineProps<{
  messages: Record<string, unknown>;
  /** can-ui 自绘按钮（Dialog 的 ×、AlertBox 的关闭）的文案，见 `@/lib/chrome`。 */
  chrome: Record<string, unknown>;
}>();
const t = createTranslator(props.messages);

interface Member extends Person {
  rating: number;
}

/** The two sides of a case: who decided it, and who it is about. */
type Side = "handler" | "subject";

const cases = ref<FeedbackCase[]>([]);
const loading = ref(true);
const saving = ref(false);
const busyId = ref<number | null>(null);
const feedback = ref<{ type: "success" | "error"; text: string } | null>(null);

const editingId = ref<number | null>(null);
// 编辑中的案件是否已公示。PATCH 是整条替换，`publish:false` 会把它撤回草稿，
// 所以编辑已公示的案件时不给「保存草稿」，只给保持公示的「保存修改」；
// 撤回走列表上带确认的「撤回公示」。
const editingPublished = ref(false);
const form = ref({
  title: "",
  summary: "",
  result: "",
  administrative: false,
});
const chosen = ref<Record<Side, Person[]>>({ handler: [], subject: [] });
const fieldErrors = ref<CaseErrors>({});

/** One picker's worth of search state per side. */
const search = ref<Record<Side, string>>({ handler: "", subject: "" });
const results = ref<Record<Side, Member[]>>({ handler: [], subject: [] });
const searching = ref<Side | null>(null);

/**
 * What differs between the two pickers, and nothing else does.
 *
 * `required` is the real difference rather than a styling one: a decision
 * nobody is named against is what this board exists to stop, while a case
 * about a process is legitimately about nobody.
 */
const pickers = computed(() => [
  {
    side: "handler" as const,
    label: t("fields.handlers"),
    hint: t("hints.handlers"),
    removeLabel: t("removeHandler"),
    error: errorText("handlers"),
    limit: LIMITS.handlers,
    required: true,
  },
  {
    side: "subject" as const,
    label: t("fields.subjects"),
    hint: t("hints.subjects"),
    removeLabel: t("removeSubject"),
    error: errorText("subjects"),
    limit: LIMITS.subjects,
    required: false,
  },
]);

const columns = computed(() => [
  { key: "code", label: t("columns.code") },
  { key: "title", label: t("columns.title") },
  { key: "subjects", label: t("columns.subjects") },
  { key: "handlers", label: t("columns.handlers") },
  { key: "status", label: t("columns.status") },
  { key: "actions", label: t("columns.actions"), align: "right" as const },
]);

function personLabel(person: Person): string {
  return person.name ? `${person.name} (${person.username})` : person.username;
}

function errorText(field: keyof CaseErrors): string | undefined {
  const key = fieldErrors.value[field];
  return key ? t(`errors.${key}`) : undefined;
}

function resetForm() {
  editingId.value = null;
  editingPublished.value = false;
  form.value = { title: "", summary: "", result: "", administrative: false };
  chosen.value = { handler: [], subject: [] };
  fieldErrors.value = {};
  search.value = { handler: "", subject: "" };
  results.value = { handler: [], subject: [] };
}

function edit(item: FeedbackCase) {
  editingId.value = item.id;
  editingPublished.value = item.status === CASE_PUBLISHED;
  form.value = {
    title: item.title,
    summary: item.summary,
    result: item.result,
    administrative: isAdministrative(item),
  };
  // Copies, not the row's own arrays: editing the form must not rewrite the
  // table underneath it before anything has been saved.
  chosen.value = {
    handler: [...item.handlers],
    subject: [...item.subjects],
  };
  fieldErrors.value = {};
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function lookup(which: Side) {
  const query = search.value[which].trim();
  if (!query) {
    results.value[which] = [];
    return;
  }

  searching.value = which;
  try {
    const response = await apiFetch(
      `/api/v1/super/members?q=${encodeURIComponent(query)}`,
    );
    const payload = await response.json().catch(() => ({}));
    results.value[which] = response.ok
      ? unwrapList<Member>(payload?.data, "members")
      : [];
  } catch {
    results.value[which] = [];
  } finally {
    searching.value = null;
  }
}

function addPerson(side: Side, member: Member, limit: number) {
  const list = chosen.value[side];
  if (list.some((p) => p.username === member.username)) return;
  if (list.length >= limit) return;
  list.push({ username: member.username, name: member.name });
  search.value[side] = "";
  results.value[side] = [];
}

function removePerson(side: Side, username: string) {
  chosen.value[side] = chosen.value[side].filter(
    (p) => p.username !== username,
  );
}

async function load() {
  loading.value = true;
  try {
    const response = await apiFetch("/api/v1/super/feedback");
    if (!response.ok) throw new Error(t("errors.load"));
    cases.value = unwrapList<FeedbackCase>(
      (await response.json().catch(() => ({})))?.data,
      "cases",
    );
  } catch (error) {
    feedback.value = {
      type: "error",
      text: error instanceof Error ? error.message : t("errors.load"),
    };
  } finally {
    loading.value = false;
  }
}

/**
 * can-api 拒绝一条公示时的那句话。
 *
 * 它不回 422 加逐字段的 `fields` —— 从前那个分支因此永远不会走到，任何拒绝都成了
 * 一句「保存失败」。它回的是 400 / 409 加一个代码，认得的代码翻成本页的措辞，不认
 * 得的照搬 `message`（仍然说清了是什么问题），5xx 才退回泛泛的那句。
 */
function caseErrorText(
  status: number,
  payload: { error?: unknown; message?: unknown } | null,
): string {
  const key = caseErrorKey(payload?.error);
  if (key) return t(key);
  if (status < 500 && typeof payload?.message === "string" && payload.message)
    return payload.message;
  return t("errors.save");
}

/** 提示条在页首，而保存按钮和列表都在它下面，失败时滚回去才看得见。 */
function showSaveError(error: unknown) {
  feedback.value = {
    type: "error",
    text: error instanceof Error ? error.message : t("errors.save"),
  };
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function save(publish: boolean) {
  const input = {
    ...form.value,
    handlers: chosen.value.handler.map((p) => p.username),
    subjects: chosen.value.subject.map((p) => p.username),
  };

  const errors = validateCase(input);
  fieldErrors.value = errors;
  if (hasErrors(errors)) return;

  saving.value = true;
  feedback.value = null;

  try {
    const editing = editingId.value;
    const wasPublished = editingPublished.value;
    const response = await apiFetch(
      editing ? `/api/v1/super/feedback/${editing}` : "/api/v1/super/feedback",
      {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        // `publish` 是布尔，不是 status 数字 —— can-api 读的是 `publish`，由
        // 它决定 status 和 publishedAt（internal/api/manage.go 的 caseInput）。
        // 之前这里发的是 `status: 0|1`，服务端根本没有这个字段：JSON 解出来
        // publish 恒为 false，于是「公示」按下去存成草稿，界面还提示已公示。
        //
        // 不发 code：编号是 can-api 生成的（feedbackCase.code 是唯一键，谁持有
        // 约束谁发号），编辑时留空即保持原值。
        body: JSON.stringify({ ...input, publish }),
      },
    );
    const payload = await response.json().catch(() => ({}));

    if (payload?.error === "titleTooLong") {
      // 标题是唯一一个 can-api 单独点名的字段，落在输入框旁边。
      fieldErrors.value = { title: "titleLength" };
      return;
    }
    if (!response.ok) throw new Error(caseErrorText(response.status, payload));

    feedback.value = {
      type: "success",
      text: t(
        publish && !wasPublished
          ? "published"
          : editing
            ? "updated"
            : "created",
      ),
    };
    resetForm();
    await load();
  } catch (error) {
    showSaveError(error);
  } finally {
    saving.value = false;
  }
}

/**
 * 撤下公示、删除都先确认：前者让一篇全网可见的公示消失，后者连编号一起作废。用页内
 * 的 Dialog 而不是 `window.confirm`：后者阻塞整页、不跟主题，和本站其余的确认也不是
 * 一个样子。
 */
const confirming = ref<{
  kind: "unpublish" | "delete";
  item: FeedbackCase;
} | null>(null);
const confirmBusy = ref(false);
const confirmCopy = computed(() => {
  const pending = confirming.value;
  if (!pending) return null;
  return pending.kind === "delete"
    ? {
        title: t("delete"),
        body: t("confirmDelete", { code: pending.item.code }),
      }
    : { title: t("unpublish"), body: t("confirmUnpublish") };
});

async function confirmPending() {
  const pending = confirming.value;
  if (!pending) return;
  confirmBusy.value = true;
  try {
    if (pending.kind === "delete") await remove(pending.item);
    else await setStatus(pending.item, CASE_DRAFT);
  } finally {
    confirmBusy.value = false;
    confirming.value = null;
  }
}

/** 公示直接发；撤下要先确认。 */
function toggleStatus(item: FeedbackCase) {
  if (item.status === CASE_PUBLISHED) {
    confirming.value = { kind: "unpublish", item };
  } else {
    void setStatus(item, CASE_PUBLISHED);
  }
}

async function setStatus(item: FeedbackCase, status: number) {
  busyId.value = item.id;
  feedback.value = null;
  try {
    // 整条回传，不是只发一个开关。这条 PATCH 在 can-api 上绑的是 Upsert ——
    // **整条替换**，不是局部更新。只发 `{status}` 有两个后果，先后发生：标题、
    // 经过、结果都是空的，先被必填校验挡成 400；而万一哪天放宽了校验，就轮到
    // 空串盖掉正文，一次公示按钮抹掉整篇案件。
    const response = await apiFetch(`/api/v1/super/feedback/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(caseUpdate(item, status === CASE_PUBLISHED)),
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(caseErrorText(response.status, payload));
    }
    await load();
  } catch (error) {
    showSaveError(error);
  } finally {
    busyId.value = null;
  }
}

async function remove(item: FeedbackCase) {
  busyId.value = item.id;
  try {
    const response = await apiFetch(`/api/v1/super/feedback/${item.id}`, {
      method: "DELETE",
    });
    if (!response.ok) throw new Error(t("errors.delete"));
    feedback.value = { type: "success", text: t("deleted") };
    await load();
  } catch (error) {
    feedback.value = {
      type: "error",
      text: error instanceof Error ? error.message : t("errors.delete"),
    };
  } finally {
    busyId.value = null;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <PageHeader
      :title="t('title')"
      :description="t('description')"
      icon="megaphone"
    />

    <AlertBox
      v-if="feedback"
      :variant="feedback.type === 'success' ? 'success' : 'danger'"
      dismissible
      :messages="chrome"
      class="mb-6"
      @dismiss="feedback = null"
    >
      {{ feedback.text }}
    </AlertBox>

    <Card
      :title="editingId ? t('editCase') : t('newCase')"
      :subtitle="t('codeHint')"
      class="mb-6"
    >
      <div class="space-y-4">
        <div
          role="group"
          :aria-label="t('textGroup')"
          aria-describedby="case-reporter-note"
          class="space-y-4"
        >
          <p id="case-reporter-note" class="text-sm text-muted">
            {{ t("reporterNote") }}
          </p>

          <Input
            v-model="form.title"
            name="title"
            :label="t('fields.title')"
            :error="errorText('title')"
            :maxlength="LIMITS.title"
            required
          />

          <Textarea
            v-model="form.summary"
            name="summary"
            :label="t('fields.summary')"
            :error="errorText('summary')"
            :maxlength="LIMITS.summary"
            :rows="3"
            required
          />

          <Textarea
            v-model="form.result"
            name="result"
            :label="t('fields.result')"
            :error="errorText('result')"
            :maxlength="LIMITS.result"
            :rows="3"
            required
          />
        </div>

        <div class="grid gap-4 lg:grid-cols-2">
          <!-- Handled by, and who the case is about. Same picker, twice. -->
          <div v-for="picker in pickers" :key="picker.side">
            <label
              :for="`case-${picker.side}-search`"
              class="block text-sm font-medium text-ink"
            >
              {{ picker.label }}
              <span
                v-if="picker.required"
                class="text-danger"
                aria-hidden="true"
                >*</span
              >
            </label>
            <p class="mt-0.5 text-xs text-muted">{{ picker.hint }}</p>

            <div
              v-if="chosen[picker.side].length"
              class="mt-2 flex flex-wrap gap-1.5"
            >
              <span
                v-for="person in chosen[picker.side]"
                :key="person.username"
                class="inline-flex items-center gap-1 rounded-control bg-surface-sunken px-2 py-1 text-xs text-ink"
              >
                {{ personLabel(person) }}
                <button
                  type="button"
                  class="text-faint hover:text-danger"
                  :aria-label="picker.removeLabel"
                  @click="removePerson(picker.side, person.username)"
                >
                  <Icon name="xMark" class="size-3.5" />
                </button>
              </span>
            </div>

            <div class="mt-2 flex gap-2">
              <input
                :id="`case-${picker.side}-search`"
                v-model="search[picker.side]"
                type="search"
                class="input"
                :placeholder="t('searchMember')"
                @keyup.enter="lookup(picker.side)"
              />
              <Button
                size="sm"
                variant="secondary"
                :loading="searching === picker.side"
                @click="lookup(picker.side)"
              >
                {{ t("search") }}
              </Button>
            </div>

            <ul v-if="results[picker.side].length" class="mt-2 space-y-1">
              <li v-for="member in results[picker.side]" :key="member.username">
                <button
                  type="button"
                  class="w-full rounded-control px-2 py-1.5 text-left text-sm hover:bg-surface-sunken"
                  @click="addPerson(picker.side, member, picker.limit)"
                >
                  {{ personLabel(member) }}
                </button>
              </li>
            </ul>
            <p v-if="picker.error" class="mt-1.5 text-sm text-danger">
              {{ picker.error }}
            </p>
          </div>
        </div>

        <div class="flex items-start gap-2 text-sm">
          <input
            id="case-administrative"
            v-model="form.administrative"
            type="checkbox"
            name="administrative"
            class="mt-1 accent-can"
            aria-describedby="case-administrative-hint"
            :disabled="saving"
          />
          <div>
            <label for="case-administrative" class="font-medium text-ink">{{
              t("fields.administrative")
            }}</label>
            <p id="case-administrative-hint" class="text-xs text-muted">
              {{ t("hints.administrative") }}
            </p>
          </div>
        </div>
      </div>

      <div class="mt-4 flex flex-wrap gap-2">
        <Button v-if="editingPublished" :loading="saving" @click="save(true)">
          {{ t("saveChanges") }}
        </Button>
        <Button
          v-if="!editingPublished"
          variant="secondary"
          :loading="saving"
          @click="save(false)"
        >
          {{ t("saveDraft") }}
        </Button>
        <Button v-if="!editingPublished" :loading="saving" @click="save(true)">
          <template #icon><Icon name="megaphone" class="size-4" /></template>
          {{ t("publish") }}
        </Button>
        <Button v-if="editingId" variant="ghost" @click="resetForm">
          {{ t("cancelEdit") }}
        </Button>
      </div>
    </Card>

    <Card :title="t('board')">
      <DataTable
        :columns="columns"
        :rows="cases"
        row-key="id"
        dense
        :loading="loading"
        :loading-label="t('loading')"
        :empty="t('noCases')"
      >
        <template #cell-code="{ row }">
          <span class="tnum font-mono text-xs font-semibold text-ink">{{
            row.code
          }}</span>
        </template>
        <template #cell-title="{ row }">
          <!-- One root: below sm DataTable lays each cell out as a flex row,
               and sibling spans would sit side by side instead of stacking.
               Wraps on wider screens too: DataTable cells are nowrap, and a
               long title used to push the actions off the right edge. -->
          <div class="min-w-0 whitespace-normal sm:min-w-48 sm:max-w-md">
            <span class="font-medium text-ink">{{ row.title }}</span>
            <span class="mt-0.5 block truncate text-xs text-faint">{{
              row.summary
            }}</span>
          </div>
        </template>
        <template #cell-subjects="{ row }">
          <span
            v-if="row.subjects.length"
            class="block whitespace-normal text-sm text-ink sm:min-w-24 sm:max-w-xs"
          >
            {{ row.subjects.map((s) => s.name ?? s.username).join("、") }}
          </span>
          <span v-else class="text-xs text-faint">—</span>
        </template>
        <template #cell-handlers="{ row }">
          <span
            class="block whitespace-normal text-sm text-ink sm:min-w-24 sm:max-w-xs"
          >
            {{
              row.handlers.map((h) => h.name ?? h.username).join("、") || "—"
            }}
          </span>
        </template>
        <template #cell-status="{ row }">
          <div class="flex flex-wrap gap-1">
            <Badge
              :variant="row.status === CASE_PUBLISHED ? 'success' : 'neutral'"
              size="sm"
            >
              {{ t(`status.${CASE_STATUS[row.status] ?? "draft"}`) }}
            </Badge>
            <Badge v-if="hidesSubjects(row)" variant="info" size="sm">
              {{ t("anonymous") }}
            </Badge>
          </div>
        </template>
        <template #cell-actions="{ row }">
          <div class="flex justify-end gap-2">
            <Button size="sm" variant="secondary" @click="edit(row)">
              {{ t("edit") }}
            </Button>
            <Button
              size="sm"
              :variant="row.status === CASE_PUBLISHED ? 'ghost' : 'primary'"
              :loading="busyId === row.id"
              @click="toggleStatus(row)"
            >
              {{
                row.status === CASE_PUBLISHED ? t("unpublish") : t("publish")
              }}
            </Button>
            <Button
              size="sm"
              variant="danger"
              :loading="busyId === row.id"
              @click="confirming = { kind: 'delete', item: row }"
            >
              {{ t("delete") }}
            </Button>
          </div>
        </template>
      </DataTable>
    </Card>

    <Dialog
      :open="!!confirming"
      size="sm"
      :title="confirmCopy?.title"
      :dismissible="!confirmBusy"
      :messages="chrome"
      @close="confirming = null"
    >
      <p class="text-sm text-muted">{{ confirmCopy?.body }}</p>
      <template #footer>
        <Button
          variant="secondary"
          :disabled="confirmBusy"
          @click="confirming = null"
        >
          {{ t("confirmKeep") }}
        </Button>
        <Button variant="danger" :loading="confirmBusy" @click="confirmPending">
          {{ confirmCopy?.title }}
        </Button>
      </template>
    </Dialog>
  </div>
</template>
