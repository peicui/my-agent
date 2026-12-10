"use client";

import { useEffect, useState } from "react";

type Goal = { id: string; title: string };
type Task = {
  id: string;
  goal_id: string | null;
  goal_title: string;
  task: string;
  done: boolean;
};
type MorningWindow = {
  canGenerate: boolean;
  inWindow: boolean;
  reason: "ok" | "too-early" | "too-late" | "already-generated";
  message: string;
  now: string;
};
type Draft = { suggestion: string; items: Task[] };
type Plan = { id: string; items: Task[]; suggestion: string; evaluation: string };

export default function MorningPage() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [win, setWin] = useState<MorningWindow | null>(null);
  const [loading, setLoading] = useState(false); // 生成草稿中
  const [committing, setCommitting] = useState(false); // 确认生成中
  const [evaluation, setEvaluation] = useState("");
  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/goals?status=active")
      .then((r) => r.json())
      .then((d) => setGoals(d.goals));
    fetch("/api/plan")
      .then((r) => r.json())
      .then((d) => {
        setPlan(d.plan ?? null);
        setWin(d.window ?? null);
      })
      .catch(() => setError("读取今天的计划失败，请刷新页面重试。"));
  }, []);

  // 第一步：生成草稿（不落库，可评估）
  async function generateDraft() {
    setLoading(true);
    setError(null);
    setEvaluation("");
    try {
      const res = await fetch("/api/plan/draft", { method: "POST" });
      const data = await res.json();
      if (data.window) setWin(data.window);
      if (!res.ok) {
        setError(data.error ?? "生成失败，请稍后重试。");
        return;
      }
      setDraft(data.draft);
    } catch {
      setError("网络或服务异常，生成失败。");
    } finally {
      setLoading(false);
    }
  }

  // 第二步：AI 评估草稿
  async function evaluate() {
    if (!draft) return;
    const tasks = nonEmptyTasks(draft.items);
    if (!tasks.length) {
      setError("计划里还没有任务，先添加一条或补上内容再评估。");
      return;
    }
    setEvaluating(true);
    setError(null);
    try {
      const res = await fetch("/api/plan/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "评估失败，请重试。");
        return;
      }
      setEvaluation(data.evaluation);
    } catch {
      setError("网络或服务异常，评估失败。");
    } finally {
      setEvaluating(false);
    }
  }

  // 第三步：确认生成（把草稿 + 评估一起落库）
  async function commit() {
    if (!draft || !evaluation.trim()) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          suggestion: draft.suggestion,
          evaluation,
          items: nonEmptyTasks(draft.items),
        }),
      });
      const data = await res.json();
      if (data.window) setWin(data.window);
      if (!res.ok) {
        setError(data.error ?? "生成失败，请稍后重试。");
        return;
      }
      setPlan(data.plan);
      setDraft(null);
      setEvaluation("");
    } catch {
      setError("网络或服务异常，生成失败。");
    } finally {
      setCommitting(false);
    }
  }

  // ---- 草稿编辑：只改本地 state，点「确认生成计划」时才一起落库 ----
  // 任何一次修改都会清掉旧的 AI 评估，避免拿改之前的评估去确认改之后的计划。
  function mutateDraftItems(fn: (items: Task[]) => Task[]) {
    setDraft((d) => (d ? { ...d, items: fn(d.items) } : d));
    setEvaluation("");
  }

  function editDraftTask(id: string, task: string) {
    mutateDraftItems((items) => items.map((t) => (t.id === id ? { ...t, task } : t)));
  }

  function deleteDraftTask(id: string) {
    mutateDraftItems((items) => items.filter((t) => t.id !== id));
  }

  function addDraftTask(goal: Goal) {
    mutateDraftItems((items) => [
      ...items,
      { id: newTaskId(), goal_id: goal.id, goal_title: goal.title, task: "", done: false },
    ]);
  }

  // 任务只能勾选完成状态，内容不可编辑（计划一旦生成就锁定）
  async function toggleTask(taskId: string, done: boolean) {
    if (!plan) return;
    const res = await fetch(`/api/plan/${plan.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle", task_id: taskId, done }),
    });
    const data = await res.json();
    if (res.ok) setPlan({ ...plan, items: data.items });
  }

  const canGenerateNow = Boolean(win?.canGenerate);
  const canCommit = Boolean(draft && evaluation.trim());

  function primaryAction() {
    if (plan || !canGenerateNow) return;
    if (!draft) generateDraft();
    else if (canCommit) commit();
  }

  const primaryLabel = plan
    ? "今日计划已生成"
    : !win
      ? "检查生成时段…"
      : !canGenerateNow
        ? "不在生成时段"
        : loading
          ? "生成草稿中…"
          : !draft
            ? "生成计划草稿"
            : committing
              ? "生成中…"
              : !evaluation
                ? "请先完成 AI 评估"
                : "确认生成计划";

  const primaryDisabled =
    Boolean(plan) || !canGenerateNow || loading || committing || (Boolean(draft) && !evaluation);

  return (
    <main className="w-full px-6 py-6 flex-1">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">晨间计划</h1>
          <button
            onClick={primaryAction}
            disabled={primaryDisabled}
            title={win?.message}
            className="bg-black text-white px-4 py-2 rounded disabled:opacity-40"
          >
            {primaryLabel}
          </button>
        </div>

        {/* 生成窗口提示：6:00–9:00，一天一次 */}
        {win && !win.canGenerate && (
          <div
            className={`border-l-4 rounded-r-lg p-4 ${win.reason === "already-generated"
              ? "bg-gray-50 border-gray-300"
              : "bg-amber-50 border-amber-400"
              }`}
          >
            <div
              className={`font-semibold mb-1 ${win.reason === "already-generated" ? "text-gray-700" : "text-amber-900"
                }`}
            >
              {win.reason === "already-generated" ? "✅ 今天的计划已生成" : "⏰ 现在不能生成计划"}
            </div>
            <p
              className={`text-sm ${win.reason === "already-generated" ? "text-gray-600" : "text-amber-800"
                }`}
            >
              {win.message}
            </p>
            {win.reason === "too-late" && !plan && (
              <p className="text-amber-700 text-xs mt-1">
                今天没有生成计划，不影响晚间的状态记录和回顾。
              </p>
            )}
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* 还没有草稿：说明流程 */}
        {!plan && !draft && (
          <div className="border rounded-lg p-6 text-sm text-gray-600 flex flex-col gap-2">
            <p className="font-medium text-gray-800">生成今天的计划分三步：</p>
            <p>1. 点右上角「生成计划草稿」，AI 根据近期状态和目标出一份草稿；草稿里可以自己增删改任务。</p>
            <p>2. 点「AI 评估我的计划」，看它是否太难或太轻松。</p>
            <p>3. 点「确认生成计划」。确认后今天的计划就锁定了，不能再改内容。</p>
          </div>
        )}

        {/* 草稿阶段：可评估、可确认 */}
        {!plan && draft && (
          <>
            <div className="flex items-center gap-2">
              <span className="text-xs bg-amber-100 text-amber-800 border border-amber-300 rounded-full px-2 py-0.5">
                草稿 · 还未生成
              </span>
              <span className="text-xs text-gray-500">
                草稿阶段可以增删改任务；评估完成后点右上角「确认生成计划」
              </span>
            </div>

            {draft.suggestion && (
              <div className="bg-blue-50 border-l-4 border-blue-400 rounded-r-lg p-4">
                <div className="font-semibold text-blue-900 mb-1">💡 AI 建议</div>
                <p className="text-blue-800 whitespace-pre-wrap">{draft.suggestion}</p>
              </div>
            )}

            <DraftTaskSections
              goals={goals}
              items={draft.items}
              onEdit={editDraftTask}
              onDelete={deleteDraftTask}
              onAdd={addDraftTask}
            />

            <div className="border rounded-lg p-4">
              <button
                onClick={evaluate}
                disabled={evaluating}
                className="border px-4 py-2 rounded disabled:opacity-50"
              >
                {evaluating ? "评估中…" : evaluation ? "🤖 重新评估" : "🤖 AI 评估我的计划"}
              </button>
              {evaluation && (
                <div className="mt-3 bg-gray-50 rounded p-4">
                  <div className="font-semibold mb-1 text-gray-700">计划评估</div>
                  <p className="whitespace-pre-wrap text-gray-800">{evaluation}</p>
                </div>
              )}
            </div>
          </>
        )}

        {/* 已生成：只读，底部显示生成时存档的评估 */}
        {plan && (
          <>
            {plan.suggestion && (
              <div className="bg-blue-50 border-l-4 border-blue-400 rounded-r-lg p-4">
                <div className="font-semibold text-blue-900 mb-1">💡 AI 建议</div>
                <p className="text-blue-800 whitespace-pre-wrap">{plan.suggestion}</p>
              </div>
            )}

            <TaskSections goals={goals} items={plan.items} onToggle={toggleTask} />

            {plan.evaluation && (
              <div className="border rounded-lg p-4 bg-gray-50">
                <div className="font-semibold mb-1 text-gray-700">
                  🤖 生成时的 AI 评估（已存档）
                </div>
                <p className="whitespace-pre-wrap text-sm text-gray-800">{plan.evaluation}</p>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}

/** 只保留有内容的任务；草稿里允许留空行，评估/落库时不要带上去。 */
function nonEmptyTasks(items: Task[]) {
  return items
    .map((t) => ({ goal_title: t.goal_title, task: t.task.trim() }))
    .filter((t) => t.task);
}

function newTaskId(): string {
  // 只在点击「添加任务」时调用，不会在预渲染阶段执行
  return (
    globalThis.crypto?.randomUUID?.() ??
    `task-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
}

/** goal_id 对不上任何活跃目标的任务（AI 返回了不一致的标题，或目标被改了名）。 */
function orphanTasks(goals: Goal[], items: Task[]): Task[] {
  return items.filter((t) => !goals.some((g) => g.id === t.goal_id));
}

function TaskSections({
  goals,
  items,
  onToggle,
}: {
  goals: Goal[];
  items: Task[];
  onToggle: (id: string, done: boolean) => void;
}) {
  const orphans = orphanTasks(goals, items);
  return (
    <>
      {goals.map((goal) => {
        const tasks = items.filter((t) => t.goal_id === goal.id);
        return (
          <section key={goal.id} className="border rounded-lg p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-semibold">{goal.title}</h2>
            </div>
            <ul className="flex flex-col gap-2">
              {tasks.map((t) => (
                <TaskRow key={t.id} t={t} onToggle={onToggle} />
              ))}
              {tasks.length === 0 && <p className="text-sm text-gray-400">还没有任务。</p>}
            </ul>
          </section>
        );
      })}
      {orphans.length > 0 && (
        <section className="border rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold">未分类</h2>
            <span className="text-xs text-gray-400">没有匹配到活跃目标的任务</span>
          </div>
          <ul className="flex flex-col gap-2">
            {orphans.map((t) => (
              <TaskRow key={t.id} t={t} onToggle={onToggle} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** 草稿阶段的可编辑版本：改文字、删除、在当前目标下新增。 */
function DraftTaskSections({
  goals,
  items,
  onEdit,
  onDelete,
  onAdd,
}: {
  goals: Goal[];
  items: Task[];
  onEdit: (id: string, task: string) => void;
  onDelete: (id: string) => void;
  onAdd: (goal: Goal) => void;
}) {
  const orphans = orphanTasks(goals, items);
  return (
    <>
      {goals.map((goal) => {
        const tasks = items.filter((t) => t.goal_id === goal.id);
        return (
          <section key={goal.id} className="border rounded-lg p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="font-semibold">{goal.title}</h2>
              <button
                onClick={() => onAdd(goal)}
                className="inline-flex items-center gap-1 text-xs text-gray-600 border border-dashed border-gray-300 rounded-full px-3 py-1 hover:border-gray-400 hover:bg-gray-50 hover:text-gray-900 transition-colors"
              >
                <span aria-hidden>＋</span>
                添加任务
              </button>
            </div>
            <ul className="flex flex-col gap-2">
              {tasks.map((t) => (
                <DraftTaskRow
                  key={t.id}
                  t={t}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              ))}
              {tasks.length === 0 && (
                <p className="text-sm text-gray-400">
                  还没有任务，点右上角「+ 添加任务」自己加一条。
                </p>
              )}
            </ul>
          </section>
        );
      })}
      {orphans.length > 0 && (
        <section className="border rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold">未分类</h2>
            <span className="text-xs text-gray-400">没有匹配到活跃目标的任务</span>
          </div>
          <ul className="flex flex-col gap-2">
            {orphans.map((t) => (
              <DraftTaskRow
                key={t.id}
                t={t}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function DraftTaskRow({
  t,
  onEdit,
  onDelete,
}: {
  t: Task;
  onEdit: (id: string, task: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <li className="flex items-center gap-2">
      <input
        value={t.task}
        onChange={(e) => onEdit(t.id, e.target.value)}
        placeholder="写一条具体、能马上开始的任务…"
        className="flex-1 border p-2 rounded text-sm"
      />
      <button
        onClick={() => onDelete(t.id)}
        title="删除任务"
        aria-label="删除任务"
        className="shrink-0 w-8 h-8 flex items-center justify-center rounded-full text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
      >
        ✕
      </button>
    </li>
  );
}

function TaskRow({
  t,
  onToggle,
}: {
  t: Task;
  onToggle: (id: string, done: boolean) => void;
}) {
  return (
    <li className="flex items-center gap-2">
      {/* <input type="checkbox" checked={t.done}
        onChange={(e) => onToggle(t.id, e.target.checked)}
        className="shrink-0" /> */}
      <span className={`flex-1 text-sm ${t.done ? "line-through text-gray-400" : ""}`}>
        {t.task}
      </span>
    </li>
  );
}
