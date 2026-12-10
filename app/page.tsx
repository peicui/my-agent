"use client";

import { useEffect, useState } from "react";

type Goal = { id: string; title: string; why: string; priority: number; status: string };
type Task = { id: string; goal_id: string | null; goal_title: string; task: string; done: boolean; effort?: string | null };
type Stat = {
  key: string;
  label: string;
  rangeLabel: string;
  start: string;
  end: string;
  total: number;
  done: number;
  rate: number | null;
};
type Range = "day" | "week" | "month";

const EFFORT_OPTIONS = [
  { key: "easy", label: "😌 轻松" },
  { key: "medium", label: "😐 适中" },
  { key: "hard", label: "😰 吃力" },
] as const;

function effortLabel(e?: string | null): string {
  if (!e) return "";
  const key = e === "ok" ? "medium" : e; // 兼容旧的 key 值
  return EFFORT_OPTIONS.find((x) => x.key === key)?.label ?? "";
}

export default function Home() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [todayPlan, setTodayPlan] = useState<{ id: string; items: Task[] } | null>(null);
  const [stats, setStats] = useState<Stat[]>([]);
  const [range, setRange] = useState<Range>("day");
  const [offset, setOffset] = useState(0);
  const [hasOlder, setHasOlder] = useState(true);
  const [energy, setEnergy] = useState<number | null>(null);
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    Promise.all([
      fetch("/api/goals?status=active").then((r) => r.json()),
      fetch("/api/plan").then((r) => r.json()),
      fetch(`/api/stats?range=${range}&offset=${offset}`).then((r) => r.json()),
      fetch("/api/daily").then((r) => r.json()),
    ])
      .then(([goalsData, planData, statsData, dailyData]) => {
        if (ignore) return;
        setGoals(goalsData.goals);
        setTodayPlan(planData.plan);
        setStats(statsData.buckets ?? []);
        setHasOlder(statsData.hasOlder ?? false);
        setEnergy(dailyData.daily?.energy ?? null);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [range, offset]);

  function switchRange(r: Range) {
    setRange(r);
    setOffset(0);
  }

  async function toggleTask(taskId: string, done: boolean, effort?: string | null) {
    if (!todayPlan) return;
    const res = await fetch(`/api/plan/${todayPlan.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle", task_id: taskId, done, effort }),
    });
    const data = await res.json();
    setTodayPlan({ ...todayPlan, items: data.items });

    // 同步刷新趋势图今天那根柱子
    const statsRes = await fetch(`/api/stats?range=${range}&offset=${offset}`);
    const statsData = await statsRes.json();
    setStats(statsData.buckets ?? []);
    setHasOlder(statsData.hasOlder ?? false);
  }

  const todayTotal = todayPlan?.items.length ?? 0;
  const todayDone = todayPlan?.items.filter((t) => t.done).length ?? 0;
  const todayRate = todayTotal > 0 ? todayDone / todayTotal : 0;

  return (
    <main className="w-full px-6 py-6 flex flex-col gap-6 flex-1">
      <header>
        <h1 className="text-2xl font-bold">今日仪表盘</h1>
      </header>

      {/* 今日待办大提示：做完自动消失，第二天重新出现 */}
      {(!todayPlan || energy === null) && (
        <div className="flex flex-col gap-3">
          {!todayPlan && (
            <a href="/morning"
              className="bg-blue-50 border-2 border-blue-300 rounded-xl p-6 flex items-center justify-between hover:bg-blue-100 transition">
              <div>
                <div className="text-xl font-bold text-blue-900">☀️ 今天的晨间计划还没做</div>
                <div className="text-sm text-blue-700 mt-1">去生成今天的计划，开启一天</div>
              </div>
              <span className="text-3xl text-blue-400">→</span>
            </a>
          )}
          {energy === null && (
            <a href="/evening"
              className="bg-amber-50 border-2 border-amber-300 rounded-xl p-6 flex items-center justify-between hover:bg-amber-100 transition">
              <div>
                <div className="text-xl font-bold text-amber-900">🌙 今天的晚间回顾还没做</div>
                <div className="text-sm text-amber-700 mt-1">去记录今天的状态，生成小结</div>
              </div>
              <span className="text-3xl text-amber-400">→</span>
            </a>
          )}
        </div>
      )}

      {/* 活跃目标（第一等公民，视觉上压过其它信息） */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-lg text-gray-900">当前活跃目标</h2>
          <a href="/goals" className="text-sm text-blue-600 hover:underline">管理 →</a>
        </div>
        {goals.length === 0 ? (
          <p className="text-gray-500 text-sm">
            还没有活跃目标，去<a href="/goals" className="text-blue-600 underline">目标页</a>新增。
          </p>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {goals.map((g) => (
              <li key={g.id} className="rounded-xl p-4 bg-gray-900 text-white flex flex-col gap-2">
                <span className="font-bold text-lg leading-snug">{g.title}</span>
                {g.why && (
                  <p className="text-sm text-gray-300 line-clamp-2">{g.why}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 当天状态 + 今日任务：大屏并排 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="border rounded-lg p-4">
          <h2 className="font-semibold mb-4 text-gray-700">当天状态</h2>
          <div className="flex items-center justify-around">
            <div className="flex flex-col items-center gap-2">
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <span key={n}
                    className={`w-4 h-4 rounded-full ${energy && n <= energy ? "bg-blue-500" : "bg-gray-200"}`} />
                ))}
              </div>
              <span className="text-sm text-gray-500">
                {energy ? `精力 ${energy}/5` : "今天还没记录精力"}
              </span>
            </div>

            <div className="flex flex-col items-center gap-1">
              <RingChart value={todayRate} />
              <span className="text-sm text-gray-500">
                {todayTotal > 0 ? `完成 ${todayDone}/${todayTotal}` : "今天还没计划"}
              </span>
            </div>
          </div>
        </section>

        <section className="border rounded-lg p-4">
          <h2 className="font-semibold mb-3 text-gray-700">今日任务</h2>
          {!todayPlan || todayTotal === 0 ? (
            <p className="text-gray-500 text-sm">
              今天还没有计划，去{" "}
              <a href="/morning" className="underline text-blue-600">晨间计划</a> 生成一个。
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {todayPlan.items.map((t) => {
                const isPending = pendingTaskId === t.id;
                return (
                  <div key={t.id}>
                    <div
                      onClick={() => {
                        if (t.done) return; // 已完成锁定，不可再选
                        setPendingTaskId(isPending ? null : t.id);
                      }}
                      className={`flex items-center gap-2 text-sm rounded px-1 py-1 select-none ${t.done
                        ? "cursor-default"
                        : isPending
                          ? "bg-blue-50 cursor-pointer"
                          : "hover:bg-gray-100 cursor-pointer"
                        }`}>
                      <span
                        className={`shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-base font-bold ${t.done ? "bg-green-500 text-white" : "border-2 border-gray-300"}`}>
                        {t.done ? "✓" : ""}
                      </span>
                      <span className="text-gray-400 text-xs w-16 shrink-0">{t.goal_title}</span>
                      <span className={`flex-1 ${t.done ? "line-through text-gray-400" : "text-gray-800"}`}>
                        {t.task}
                      </span>
                      {t.effort && (
                        <span className="shrink-0 text-xs text-gray-500">{effortLabel(t.effort)}</span>
                      )}
                    </div>
                    {isPending && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 pl-8">
                        <span className="text-xs text-gray-400">这次完成感觉：</span>
                        {EFFORT_OPTIONS.map((e) => (
                          <button key={e.key}
                            onClick={() => { toggleTask(t.id, true, e.key); setPendingTaskId(null); }}
                            className="text-xs border rounded-full px-3 py-1 hover:bg-gray-100">
                            {e.label}
                          </button>
                        ))}
                        <button onClick={() => setPendingTaskId(null)}
                          className="text-xs text-gray-400 px-1 hover:text-gray-600">取消</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 日/周/月完成率趋势 */}
      <section className="border rounded-lg p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-gray-700">完成率趋势</h2>
          <div className="flex items-center gap-2 text-sm">
            <button onClick={() => setOffset((o) => o + 1)} disabled={!hasOlder}
              className="border px-2 py-1 rounded disabled:opacity-30" aria-label="往前">
              ◀
            </button>
            <span className="text-xs text-gray-500 tabular-nums min-w-40 text-center">
              {stats.length > 0 ? `${stats[0].start} ~ ${stats[stats.length - 1].end}` : "—"}
            </span>
            <button onClick={() => setOffset((o) => Math.max(0, o - 1))} disabled={offset === 0}
              className="border px-2 py-1 rounded disabled:opacity-30" aria-label="往后">
              ▶
            </button>
            <div className="flex gap-1">
              {([
                ["day", "日"],
                ["week", "周"],
                ["month", "月"],
              ] as const).map(([key, label]) => (
                <button key={key} onClick={() => switchRange(key)}
                  className={`px-3 py-1 rounded ${range === key ? "bg-black text-white" : "border"}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <CompletionChart buckets={stats} offset={offset} range={range} />
      </section>
    </main>
  );
}

function RingChart({ value, size = 88 }: { value: number; size?: number }) {
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, Math.max(0, value));
  const color = pct === 1 ? "#16a34a" : pct > 0 ? "#3b82f6" : "#d1d5db";

  return (
    <svg width={size} height={size} role="img" aria-label={`完成率 ${Math.round(pct * 100)}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e5e7eb" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color}
        strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={`${pct * c} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central"
        fontSize="16" fontWeight="bold" fill="#111827">
        {Math.round(pct * 100)}%
      </text>
    </svg>
  );
}

function CompletionChart({ buckets, offset, range }: { buckets: Stat[]; offset: number; range: Range }) {
  const width = 720;
  const height = 240;
  const pad = { top: 16, right: 16, bottom: 28, left: 36 };
  const chartW = width - pad.left - pad.right;
  const chartH = height - pad.top - pad.bottom;

  const barGap = 8;
  const count = Math.max(buckets.length, 1);
  const barW = Math.max(2, chartW / count - barGap);
  const yTicks = [0, 0.5, 1];

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="img" aria-label="完成率趋势图">
      {yTicks.map((t) => {
        const y = pad.top + chartH - t * chartH;
        return (
          <g key={t}>
            <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="#e5e7eb" strokeWidth={1} />
            <text x={pad.left - 8} y={y + 4} textAnchor="end" fontSize={10} fill="#9ca3af">
              {Math.round(t * 100)}%
            </text>
          </g>
        );
      })}

      {buckets.map((b, i) => {
        const x = pad.left + i * (barW + barGap);
        const h = b.rate == null ? 0 : b.rate * chartH;
        const y = pad.top + chartH - h;
        // 当前页的最后一根就是「现在」
        const isCurrent = offset === 0 && i === buckets.length - 1;
        return (
          <g key={b.key}>
            <rect x={x} y={y} width={barW} height={Math.max(h, b.rate == null ? 2 : 0)}
              rx={2} fill={b.rate == null ? "#e5e7eb" : isCurrent ? "#1d4ed8" : "#3b82f6"}>
              <title>
                {`${b.rangeLabel}：${b.rate == null ? "无计划" : `完成 ${b.done}/${b.total}（${Math.round(b.rate * 100)}%）`}`}
              </title>
            </rect>
            <text x={x + barW / 2} y={height - pad.bottom + 16} textAnchor="middle"
              fontSize={range === "week" ? 8 : 9} fill={isCurrent ? "#1d4ed8" : "#9ca3af"}>
              {range === "week"
                ? `${b.start.slice(5)}~${b.end.slice(5)}`
                : b.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
