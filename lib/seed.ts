import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { nowLocal } from "./time";

export function seedIfEmpty(db: Database.Database) {
    // 1. 幂等：已有数据就跳过
    const { c } = db.prepare("SELECT COUNT(*) AS c FROM goals").get() as { c: number };
    if (c > 0) return;

    // 2. 准备插入
    const insert = db.prepare(`
    INSERT INTO goals (id, title, description, why, status, priority, track_questions, created_at)
    VALUES (@id, @title, @description, @why, 'active', 3, @track_questions, @created_at)
  `);

    // 3. 循环插 3 个种子目标
    const seeds = [
        {
            title: "睡眠",
            description: "……",       // 你填
            why: "……",               // 你填：为什么想做这个
            track_questions: ["昨晚几点睡？", "睡了几小时、质量 1-5？"],
        },
        {
            title: "运动",
            description: "……",
            why: "……",
            track_questions: ["今天动了多久、什么形式？", "强度感觉 1-5？"],
        },
        {
            title: "技术学习",
            description: "……",
            why: "……",
            track_questions: ["今天学了什么？", "花了多少分钟？", "哪里卡住了？"],
        },
    ];

    for (const s of seeds) {
        insert.run({
            id: randomUUID(),
            title: s.title,
            description: s.description,
            why: s.why,
            track_questions: JSON.stringify(s.track_questions),
            created_at: nowLocal(),
        });
    }
}