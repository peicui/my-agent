"use client";

import { useEffect, useState } from "react";

type Goal = {
    id: string;
    title: string;
    description: string;
    why: string;
    priority: number;
    status: string;
    track_questions: string;
};

const STATUS_LABELS: Record<string, string> = {
    active: "活跃",
    paused: "暂停",
    completed: "完成",
    archived: "归档",
};

export default function GoalsPage() {
    const [goals, setGoals] = useState<Goal[]>([]);
    const [filter, setFilter] = useState("active");
    const [showForm, setShowForm] = useState(false);
    const [title, setTitle] = useState("");
    const [why, setWhy] = useState("");
    const [trackQuestions, setTrackQuestions] = useState("");

    async function loadGoals(status: string) {
        const res = await fetch(`/api/goals?status=${status}`);
        const data = await res.json();
        setGoals(data.goals);
    }

    useEffect(() => {
        // 快速切换筛选时丢弃过期请求，避免旧结果覆盖新结果
        let ignore = false;
        fetch(`/api/goals?status=${filter}`)
            .then((res) => res.json())
            .then((data) => {
                if (!ignore) setGoals(data.goals);
            });
        return () => {
            ignore = true;
        };
    }, [filter]);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        await fetch("/api/goals", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                title,
                why,
                track_questions: trackQuestions
                    .split(/[,，]/)
                    .map((s) => s.trim())
                    .filter(Boolean),
            }),
        });
        setTitle(""); setWhy(""); setTrackQuestions("");
        setShowForm(false);
        loadGoals(filter);
    }

    async function updateStatus(id: string, status: string) {
        const note = window.prompt("为什么？（一句话，留痕，可留空）");
        // 点「取消」返回 null：什么都不做，目标状态保持不变
        if (note === null) return;

        await fetch(`/api/goals/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status, note }),
        });
        loadGoals(filter);
    }

    return (
        <main className="w-full px-6 py-6 flex-1">
            <div className="flex items-center justify-between mb-4">
                <h1 className="text-2xl font-bold">目标管理</h1>
                <button onClick={() => setShowForm(!showForm)}
                    className="bg-black text-white px-4 py-2 rounded text-sm font-medium">
                    {showForm ? "收起表单" : "➕ 新增目标"}
                </button>
            </div>

            {showForm && (
                <form onSubmit={handleSubmit} className="flex flex-col gap-2 mb-6 border rounded-lg p-4">
                    <input value={title} onChange={(e) => setTitle(e.target.value)}
                        placeholder="目标名称（必填）" className="border p-2 rounded" />
                    <input value={why} onChange={(e) => setWhy(e.target.value)}
                        placeholder="为什么做这个（动机）" className="border p-2 rounded" />
                    <input value={trackQuestions} onChange={(e) => setTrackQuestions(e.target.value)}
                        placeholder="每晚要问的问题，逗号分隔（可留空）" className="border p-2 rounded" />
                    <button type="submit" className="bg-black text-white p-2 rounded">保存目标</button>
                </form>
            )}

            <div className="flex gap-2 mb-4">
                {["active", "paused", "completed", "archived", "all"].map((f) => (
                    <button key={f} onClick={() => setFilter(f)}
                        className={`px-3 py-1 border rounded ${filter === f ? "bg-black text-white" : ""}`}>
                        {STATUS_LABELS[f] ?? f}
                    </button>
                ))}
            </div>

            <ul className="flex flex-col gap-2">
                {goals.map((g) => (
                    <li key={g.id} className="border p-3 rounded-lg">
                        <div className="font-semibold">{g.title}</div>
                        <div className="text-sm text-gray-500">
                            状态 {STATUS_LABELS[g.status] ?? g.status}
                        </div>
                        <div className="flex gap-2 mt-2">
                            {g.status !== "active" && (
                                <button onClick={() => updateStatus(g.id, "active")}
                                    className="text-sm border px-2 py-1 rounded">恢复</button>
                            )}
                            {g.status === "active" && (
                                <>
                                    <button onClick={() => updateStatus(g.id, "paused")}
                                        className="text-sm border px-2 py-1 rounded">暂停</button>
                                    <button onClick={() => updateStatus(g.id, "completed")}
                                        className="text-sm border px-2 py-1 rounded">完成</button>
                                    <button onClick={() => updateStatus(g.id, "archived")}
                                        className="text-sm border px-2 py-1 rounded">归档</button>
                                </>
                            )}
                        </div>
                    </li>
                ))}
            </ul>
        </main>
    );
}
