"use client";

import { useEffect, useRef, useState } from "react";

type CoachMessage = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "总结一下我最近的状态",
  "我这周完成得怎么样？",
  "我现在有点没劲，跟我说说",
];

export default function CoachChat() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmingClear, setConfirmingClear] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // 每次打开都是一段新对话：清空上一次的消息，不读服务端历史
  function openChat() {
    setOpen(true);
    setMessages([]);
    setError(null);
  }

  // 滚到底部
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading, open]);

  // 打开时聚焦输入框，Esc 关闭
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // 打开时锁住页面滚动
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // 清空确认 3 秒后自动收起
  useEffect(() => {
    if (!confirmingClear) return;
    const timer = setTimeout(() => setConfirmingClear(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmingClear]);

  async function send(raw: string) {
    const content = raw.trim();
    if (!content || loading) return;

    const history = messages;
    setError(null);
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content }]);
    setLoading(true);
    try {
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: content, history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "教练暂时没回应");
      setMessages((prev) => [...prev, { role: "assistant", content: data.reply }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "教练暂时没回应");
    } finally {
      setLoading(false);
    }
  }

  // 服务端不存对话，清空只需要清浏览器里的这份消息
  function clear() {
    setConfirmingClear(false);
    setMessages([]);
    setError(null);
  }

  return (
    <>
      <button
        onClick={openChat}
        className="hover:text-black flex items-center gap-1"
        aria-haspopup="dialog"
      >
        💬 教练
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* 遮罩 */}
          <div
            className="absolute inset-0 bg-black/25"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-label="成长教练对话"
            className="relative w-full sm:w-105 h-full bg-white shadow-2xl flex flex-col"
          >
            {/* 头部 */}
            <div className="flex items-center justify-between px-4 py-3 border-b">
              <div>
                <div className="font-bold text-gray-900">成长教练</div>
                <div className="text-xs text-gray-500">
                  记得你最近的状态与进展 · 每次打开都是新对话
                </div>
              </div>
              <div className="flex items-center gap-3 text-sm">
                {confirmingClear ? (
                  <>
                    <button onClick={clear} className="text-red-600 hover:underline">
                      确认清空
                    </button>
                    <button
                      onClick={() => setConfirmingClear(false)}
                      className="text-gray-500 hover:text-black"
                    >
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => setConfirmingClear(true)}
                    disabled={messages.length === 0 || loading}
                    className="text-gray-500 hover:text-black disabled:opacity-40"
                  >
                    清空
                  </button>
                )}
                <button
                  onClick={() => setOpen(false)}
                  aria-label="关闭"
                  className="text-gray-500 hover:text-black text-lg leading-none"
                >
                  ×
                </button>
              </div>
            </div>

            {/* 消息区 */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-3">
              {messages.length === 0 && (
                <div className="flex flex-col gap-3 mt-2">
                  <p className="text-sm text-gray-600">
                    我可以结合你的活跃目标、最近完成情况和晚间小结，告诉你现在走到哪了。
                  </p>
                  <div className="flex flex-col gap-2">
                    {SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        onClick={() => send(s)}
                        disabled={loading}
                        className="text-left text-sm border rounded-lg px-3 py-2 hover:bg-gray-50 disabled:opacity-50"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap leading-relaxed ${
                      m.role === "user"
                        ? "bg-gray-900 text-white rounded-br-sm"
                        : "bg-gray-100 text-gray-800 rounded-bl-sm"
                    }`}
                  >
                    {m.content}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="flex justify-start">
                  <div className="bg-gray-100 rounded-2xl rounded-bl-sm px-3 py-2 text-sm text-gray-500 flex items-center gap-2">
                    <span className="flex gap-1">
                      <span className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce" />
                      <span
                        className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce"
                        style={{ animationDelay: "120ms" }}
                      />
                      <span
                        className="w-1.5 h-1.5 bg-gray-400 rounded-full animate-bounce"
                        style={{ animationDelay: "240ms" }}
                      />
                    </span>
                    正在翻看你的记录…
                  </div>
                </div>
              )}

              {error && (
                <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </div>
              )}
            </div>

            {/* 输入区 */}
            <div className="border-t px-3 py-3">
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send(input);
                    }
                  }}
                  rows={2}
                  placeholder="说说你现在的情况…（Enter 发送，Shift+Enter 换行）"
                  className="flex-1 resize-none border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gray-300"
                />
                <button
                  onClick={() => send(input)}
                  disabled={!input.trim() || loading}
                  className="bg-black text-white rounded-lg px-4 py-2 text-sm disabled:opacity-40 shrink-0"
                >
                  发送
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
