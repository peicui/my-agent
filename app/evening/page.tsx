"use client";

import { useEffect, useRef, useState } from "react";

const REFLECT_MIN_MS = 10 * 60 * 1000; // 至少反思 10 分钟
const REFLECT_MIN_SEC = 10 * 60;

type Reaction = "accurate" | "inaccurate" | null;
type ReviewKind = "daily" | "weekly" | "monthly";

const REVIEW_LABEL: Record<ReviewKind, string> = {
  daily: "日回顾",
  weekly: "周回顾",
  monthly: "月回顾",
};

const REVIEW_TITLE: Record<ReviewKind, string> = {
  daily: "今日小结",
  weekly: "本周小结",
  monthly: "本月小结",
};

export default function EveningPage() {
  const [energy, setEnergy] = useState(3);
  const [freeText, setFreeText] = useState("");
  const [summary, setSummary] = useState("");
  const [reflectionId, setReflectionId] = useState<string | null>(null);
  const [reaction, setReaction] = useState<Reaction>(null);
  const [savingReaction, setSavingReaction] = useState(false);
  const [reactionError, setReactionError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [loadingState, setLoadingState] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState("");
  // 周日额外有周回顾，月末最后一天额外有月回顾
  const [reviewKind, setReviewKind] = useState<ReviewKind>("daily");
  const [reviewText, setReviewText] = useState("");
  const [reviewSummary, setReviewSummary] = useState("");

  // 进入页面先问服务端：今天是不是已经提交过了、今晚要不要做周/月回顾
  useEffect(() => {
    fetch("/api/checkin")
      .then((r) => r.json())
      .then((d) => {
        if (d.review_kind) setReviewKind(d.review_kind);
        setReviewSummary(d.review_summary ?? "");
        if (d.submitted) {
          setSubmitted(true);
          setSummary(d.summary || "");
          setReflectionId(d.reflection_id ?? null);
          setReaction(d.reaction ?? null);
          if (typeof d.energy === "number") setEnergy(d.energy);
          if (d.free_text) setFreeText(d.free_text);
        }
      })
      .catch(() => { })
      .finally(() => setLoadingState(false));
  }, []);

  // 记录「这条小结准不准」；再点一次同一个按钮表示取消
  async function react(value: "accurate" | "inaccurate") {
    if (!reflectionId || savingReaction) return;
    const next: Reaction = reaction === value ? null : value;
    setSavingReaction(true);
    setReactionError("");
    try {
      const res = await fetch(`/api/reflections/${reflectionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reaction: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "评价保存失败");
      setReaction(data.reaction ?? null);
    } catch (e) {
      setReactionError(e instanceof Error ? e.message : "评价保存失败");
    } finally {
      setSavingReaction(false);
    }
  }

  // 只累计「页面可见」的时长：切到别的标签页/最小化时暂停
  const accumulatedRef = useRef(0);
  const visibleSinceRef = useRef<number | null>(null);

  function elapsedMs(): number {
    const running = visibleSinceRef.current === null ? 0 : Date.now() - visibleSinceRef.current;
    return accumulatedRef.current + running;
  }

  // 每次进入本页重新计时（刷新、切走再回来都从 0 开始）
  useEffect(() => {
    accumulatedRef.current = 0;
    visibleSinceRef.current = document.visibilityState === "visible" ? Date.now() : null;

    // 清掉旧版本留下的跨天累计记录
    try {
      localStorage.removeItem("evening_start");
    } catch { }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") {
        if (visibleSinceRef.current === null) visibleSinceRef.current = Date.now();
      } else {
        if (visibleSinceRef.current !== null) {
          accumulatedRef.current += Date.now() - visibleSinceRef.current;
          visibleSinceRef.current = null;
        }
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    const timer = setInterval(() => {
      setElapsedSec(Math.floor(elapsedMs() / 1000));
    }, 1000);

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearInterval(timer);
    };
  }, []);

  const canSubmit = elapsedSec >= REFLECT_MIN_SEC;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (elapsedMs() < REFLECT_MIN_MS) {
      setError(
        `反思时间不足：每次进入这个页面都要重新计满 10 分钟才能提交（离开页面或切走标签页不计时）。`
      );
      return;
    }
    setError("");
    setSubmitting(true);
    const res = await fetch("/api/checkin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ energy, free_text: freeText, review_text: reviewText }),
    });
    const data = await res.json();
    if (res.status === 409) {
      // 别人/另一个标签页已经提交过
      setSubmitted(true);
      setError(data.error ?? "今天已经提交过了。");
      setSubmitting(false);
      return;
    }
    if (!res.ok) {
      setError(data.error ?? "提交失败，请稍后重试。");
      setSubmitting(false);
      return;
    }
    setSubmitted(true);
    setSummary(data.summary);
    setReflectionId(data.reflection_id ?? null);
    setReaction(null);
    if (data.review_kind) setReviewKind(data.review_kind);
    setReviewSummary(data.review_summary ?? "");
    setSubmitting(false);
  }

  return (
    <main className="w-full px-6 py-6 flex-1">
      <h1 className="text-2xl font-bold mb-4">晚间回顾</h1>

      {reviewKind !== "daily" && !submitted && (
        <p className="text-sm text-gray-500 -mt-2 mb-4">
          {reviewKind === "weekly" ? "今天是周日" : "今天是本月最后一天"}：提交后除了今日小结，还会生成
          {REVIEW_LABEL[reviewKind]}总结。
        </p>
      )}

      {/* 今日已完成：一眼可见，且表单锁定 */}
      {submitted && (
        <div className="border border-green-300 bg-green-50 text-green-800 rounded p-4 mb-6">
          <div className="font-bold text-lg">✅ 今天已完成晚间反省</div>
          <div className="text-sm mt-1">一天只能提交一次，明天再来。</div>
        </div>
      )}

      {summary && (
        <div className="border p-4 mb-6 bg-gray-50 rounded">
          <h2 className="font-bold mb-2">今日小结</h2>
          <p className="whitespace-pre-wrap">{summary}</p>

          {/* 对 AI 小结的评价：准 / 不太准 */}
          {reflectionId && (
            <div className="mt-4 pt-3 border-t border-gray-200">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm text-gray-600">这条小结准吗？</span>
                <button
                  type="button"
                  onClick={() => react("accurate")}
                  disabled={savingReaction}
                  aria-pressed={reaction === "accurate"}
                  className={`px-3 py-1.5 rounded border text-sm disabled:opacity-50 ${reaction === "accurate" ? "bg-green-600 text-white border-green-600" : "hover:bg-gray-100"
                    }`}
                >
                  👍 准
                </button>
                <button
                  type="button"
                  onClick={() => react("inaccurate")}
                  disabled={savingReaction}
                  aria-pressed={reaction === "inaccurate"}
                  className={`px-3 py-1.5 rounded border text-sm disabled:opacity-50 ${reaction === "inaccurate" ? "bg-red-600 text-white border-red-600" : "hover:bg-gray-100"
                    }`}
                >
                  👎 不太准
                </button>
                <span className="text-xs text-gray-400">
                  {reaction ? "已记录，再点一次可取消" : "你的评价会存下来"}
                </span>
              </div>
              {reactionError && (
                <div className="text-sm text-red-600 mt-2">{reactionError}</div>
              )}
            </div>
          )}
        </div>
      )}

      {reviewSummary && (
        <div className="border p-4 mb-6 bg-blue-50 rounded">
          <h2 className="font-bold mb-2">{REVIEW_TITLE[reviewKind]}</h2>
          <p className="whitespace-pre-wrap">{reviewSummary}</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* 精力分 */}
        <div>
          <label className="block mb-2 text-sm text-gray-600">今天精力分</label>
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" onClick={() => setEnergy(n)} disabled={submitted}
                className={`w-11 h-11 rounded border text-lg disabled:cursor-not-allowed ${energy === n ? "bg-black text-white" : ""}`}>
                {n}
              </button>
            ))}
          </div>
        </div>

        {/* 自由说（主输入） */}
        <div>
          <label className="block mb-2 text-sm text-gray-600">
            随便说说今天（状态、感受、做了什么、卡在哪）
          </label>
          <textarea value={freeText} onChange={(e) => setFreeText(e.target.value)}
            rows={6}
            disabled={submitted}
            placeholder="比如：今天工作有点累，但晚上把拖了很久的报告写完了。运动没做，因为下午一直开会，回家就不想动了…"
            className="border p-3 w-full rounded disabled:bg-gray-50 disabled:text-gray-500" />
        </div>

        {/* 周日/月末：额外的周回顾、月回顾补充（可选） */}
        {reviewKind !== "daily" && !submitted && (
          <div>
            <label className="block mb-2 text-sm text-gray-600">
              {REVIEW_LABEL[reviewKind]}补充（可选）：这{reviewKind === "weekly" ? "一" : "一个"}
              周整体感觉、最想记住的事、没做到的地方
            </label>
            <textarea
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              rows={5}
              placeholder={
                reviewKind === "weekly"
                  ? "比如：这周前三天挺稳，周四周五熬夜后状态垮了；运动只做了两次，但报告写完了…"
                  : "比如：这个月最大的变化是开始固定早起；学习计划总是被工作挤掉，下个月想砍掉一半…"
              }
              className="border p-3 w-full rounded"
            />
          </div>
        )}

        {/* 反思时长门槛提示 */}
        {!submitted && (canSubmit ? (
          <div className="text-sm text-green-600">✓ 已专注反思满 10 分钟，可以提交</div>
        ) : (
          <div className="text-sm text-gray-500">
            本次已专注 {Math.floor(elapsedSec / 60)} 分 {elapsedSec % 60} 秒 · 还需{" "}
            {Math.floor((REFLECT_MIN_SEC - elapsedSec) / 60)} 分 {(REFLECT_MIN_SEC - elapsedSec) % 60} 秒
            <span className="block text-xs text-gray-400 mt-1">
              每次进入本页重新计时；离开页面或切到别的标签页不计时。
            </span>
          </div>
        ))}

        {error && (
          <div className="bg-red-50 border border-red-300 text-red-700 p-3 rounded text-sm">
            {error}
          </div>
        )}

        <button type="submit" disabled={submitting || !canSubmit || submitted || loadingState}
          className="bg-black text-white p-3 rounded disabled:opacity-40">
          {submitted
            ? "今日已提交"
            : submitting
              ? "生成中…"
              : canSubmit
                ? "提交并生成今日小结"
                : `还需 ${Math.floor((REFLECT_MIN_SEC - elapsedSec) / 60)}:${String(
                  (REFLECT_MIN_SEC - elapsedSec) % 60
                ).padStart(2, "0")} 才能提交`}
        </button>
      </form>
    </main>
  );
}
