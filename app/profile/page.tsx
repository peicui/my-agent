"use client";

import { useEffect, useRef, useState } from "react";

type Notice = { type: "success" | "error"; text: string };

type Fact = {
  id: string;
  text: string;
  dimension: string;
  condition: string;
  polarity: string;
  status: "active" | "disputed" | "retired";
  count_7d: number;
  count_30d: number;
  first_seen: string | null;
  last_seen: string | null;
};

type Job = { name: string; last_run_at: string | null; last_error: string | null };

export default function ProfilePage() {
  const [vision, setVision] = useState("");
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const [facts, setFacts] = useState<Fact[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [consolidating, setConsolidating] = useState<"weekly" | "monthly" | null>(null);
  const [factsError, setFactsError] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetch("/api/profile")
      .then((r) => r.json())
      .then((d) => {
        const v = d.vision ?? "";
        setVision(v);
        setDraft(v);
        setFacts(d.facts ?? []);
        setJobs(d.jobs ?? []);
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  // 进入编辑态后把焦点交给输入框，等待用户输入
  useEffect(() => {
    if (editing) textareaRef.current?.focus();
  }, [editing]);

  // 提示 2.5 秒后自动消失
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  function startEdit() {
    setDraft(vision);
    setNotice(null);
    setEditing(true);
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vision: draft }),
      });
      if (!res.ok) throw new Error("保存失败");
      const d = await res.json();
      setVision(d.vision ?? draft);
      setEditing(false);
      setNotice({ type: "success", text: "保存成功" });
    } catch {
      setNotice({ type: "error", text: "保存失败，请重试" });
    } finally {
      setSaving(false);
    }
  }

  async function consolidate(period: "weekly" | "monthly") {
    setConsolidating(period);
    setFactsError("");
    try {
      const res = await fetch("/api/profile/consolidate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ period }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data.error ?? (Array.isArray(data.errors) ? data.errors.join("；") : "整理失败")
        );
      }
      const r = await fetch("/api/profile");
      const d = await r.json();
      setFacts(d.facts ?? []);
      setJobs(d.jobs ?? []);
    } catch (e) {
      setFactsError(e instanceof Error ? e.message : "整理失败，请稍后重试");
    } finally {
      setConsolidating(null);
    }
  }

  const visibleFacts = facts.filter((f) => f.status !== "retired");
  const weeklyJob = jobs.find((j) => j.name === "weekly");
  const monthlyJob = jobs.find((j) => j.name === "monthly");

  return (
    <main className="w-full px-6 py-6 flex-1">
      <div className="flex items-center justify-between mb-2">
        <h1 className="text-2xl font-bold">长期画像</h1>
        {!editing && (
          <button
            onClick={startEdit}
            disabled={!loaded}
            className="border px-4 py-1.5 rounded text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            编辑
          </button>
        )}
      </div>
      <p className="text-sm text-gray-500 mb-4">
        写下你想成为什么样的人、你的长期愿望。AI 每次生成小结和计划时，都会<strong>优先</strong>参考这段画像。
      </p>

      {editing ? (
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={10}
          placeholder={"例如：\n我想成为一个健康、自律、持续学习的人。\n长期愿望是在三年内能独立做出自己的产品，同时保持身体和精神都处在好的状态。\n我容易三分钟热度，需要别人帮我把大目标拆成小步。"}
          className="border p-3 w-full rounded mb-4 focus:outline-none focus:ring-2 focus:ring-gray-400"
        />
      ) : (
        <div className="border rounded p-3 w-full mb-4 min-h-66 whitespace-pre-wrap text-gray-800 bg-gray-50">
          {vision ? (
            vision
          ) : (
            <span className="text-gray-400">
              还没有写长期画像。点击右上角「编辑」开始写…
            </span>
          )}
        </div>
      )}

      <div className="flex items-center gap-3">
        {editing && (
          <>
            <button
              onClick={save}
              disabled={saving}
              className="bg-black text-white px-6 py-2 rounded disabled:opacity-50"
            >
              {saving ? "保存中…" : "保存"}
            </button>
            <button
              onClick={() => {
                setDraft(vision);
                setNotice(null);
                setEditing(false);
              }}
              disabled={saving}
              className="border px-4 py-2 rounded text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              取消
            </button>
          </>
        )}
        {notice && (
          <span
            className={`text-sm ${
              notice.type === "success" ? "text-green-600" : "text-red-600"
            }`}
          >
            {notice.type === "success" ? "✓ " : ""}
            {notice.text}
          </span>
        )}
      </div>

      <section className="mt-10 border-t pt-6">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-semibold">AI 对你的观察</h2>
          <div className="flex gap-2 text-sm">
            <button
              onClick={() => consolidate("weekly")}
              disabled={consolidating !== null}
              className="border px-3 py-1.5 rounded hover:bg-gray-50 disabled:opacity-50"
            >
              {consolidating === "weekly" ? "整理中…" : "整理本周（周一–周日）"}
            </button>
            <button
              onClick={() => consolidate("monthly")}
              disabled={consolidating !== null}
              className="border px-3 py-1.5 rounded hover:bg-gray-50 disabled:opacity-50"
            >
              {consolidating === "monthly" ? "整理中…" : "整理本月（1 号至今）"}
            </button>
          </div>
        </div>
        <p className="text-xs text-gray-500 mb-3">
          周回顾提交后自动整理本周（周一–周日），月末回顾提交后自动整理本月（1 号至今）；也可以在这里手动跑。
          只有「生效中」的条目会参与 AI 判断；「争议中」暂不参与，等下个月整理时裁决。
        </p>

        {consolidating && (
          <div className="text-sm text-gray-500 mb-3">
            正在整理…需要调用一次 AI，约 10–30 秒。
          </div>
        )}
        {factsError && <div className="text-sm text-red-600 mb-3">{factsError}</div>}

        {visibleFacts.length === 0 ? (
          <p className="text-sm text-gray-400">
            还没有整理出长期模式。提交几次晚间反省后，点上面的按钮整理一次试试。
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {visibleFacts.map((f) => (
              <li key={f.id} className="border rounded-lg p-3">
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={`text-sm ${
                      f.status === "disputed" ? "text-gray-500" : "text-gray-800"
                    }`}
                  >
                    {f.text}
                  </span>
                  <span className="text-xs text-gray-500 whitespace-nowrap">
                    本周 {f.count_7d} 次 · 本月 {f.count_30d} 次
                  </span>
                </div>
                <div className="text-xs text-gray-400 mt-1 flex gap-2 flex-wrap">
                  <span>
                    {f.dimension} / {f.condition} / {f.polarity}
                  </span>
                  {f.status === "disputed" && (
                    <span className="text-amber-600">争议中：暂不参与 AI 判断</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="text-xs text-gray-400 mt-4">
          上次周整理：
          {weeklyJob?.last_run_at
            ? weeklyJob.last_run_at.slice(0, 16).replace("T", " ")
            : "从未"}
          {" · "}
          上次月整理：
          {monthlyJob?.last_run_at
            ? monthlyJob.last_run_at.slice(0, 16).replace("T", " ")
            : "从未"}
          {weeklyJob?.last_error && (
            <span className="text-red-500 block mt-1">周整理失败：{weeklyJob.last_error}</span>
          )}
          {monthlyJob?.last_error && (
            <span className="text-red-500 block mt-1">月整理失败：{monthlyJob.last_error}</span>
          )}
        </div>
      </section>
    </main>
  );
}
