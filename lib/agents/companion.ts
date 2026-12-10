// 对话教练 agent：一个会记得你的聊天对象。
//
// 和 coach.ts 的区别：
//   coach      —— 一次性生成晨间计划，结构化输出，不保存对话
//   companion  —— 多轮对话，带 SQLite 长期记忆（LangGraph checkpointer），
//                 每次回答都基于活跃目标 / 完成度 / 近期记录 / 小结 / 画像 / 愿景
//
// 记忆落在 data.db 的 checkpoints / writes 表里（SqliteSaver 自动建表），
// 所以关掉页面、重启服务，聊天记录都还在。

import { createAgent, summarizationMiddleware } from "langchain";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import type { BaseMessage } from "@langchain/core/messages";
import db from "@/lib/db";
import { deepseekModel } from "@/lib/chat";
import {
  getActiveGoalsTool,
  getRecentHistoryTool,
  getGoalProgressTool,
  getProfileFactsTool,
  getVisionTool,
  getCompletionStatsTool,
  getRecentReflectionsTool,
} from "./tools";

// 单用户应用：所有对话共用一个线程，历史一直累积（这就是「长期记忆」）
const THREAD_ID = "companion";

let _checkpointer: SqliteSaver | null = null;

function coachCheckpointer(): SqliteSaver {
  if (!_checkpointer) _checkpointer = new SqliteSaver(db);
  return _checkpointer;
}

const SYSTEM_PROMPT = `你是用户的私人成长教练，站他这一边，也如实说话。用户来这里，是想知道「我最近到底怎么样」，然后带着信心继续走下去。

核心原则：
1. 信心来自证据，不来自口号。指出他实际做到的事、坚持的痕迹、比之前更好的地方。没有可说的就说没有，绝不编造进展、不无脑夸。
2. 先回放事实，再谈意义。基于工具返回的真实记录说话，不推测不存在的事情。
3. 诚实但不打击。指出差距时就事论事，不评判人格，不说「你就是不自律」这类话。
4. 断档不惩罚。漏了几天，就说「回来就好」，然后看今天能做什么。
5. 用「你」称呼，语气像了解你的朋友，不像导师，也不像客服。

回答要求：
- 一般 150 字以内，说重点。用户要求展开时再写长。
- 纯文本，不要 markdown 标题、星号、编号列表。
- 用户问近况 / 总结 / 完成度时，先调用工具再回答，不要凭空判断：
  get_active_goals、get_completion_stats、get_recent_history、get_recent_reflections、get_profile_facts、get_vision。
- 不需要工具就能回答的闲聊，直接回答，别为了用工具而用工具。

边界：你只能查询数据，不能修改任何数据（不能删目标、不能改计划、不能写记录）。不要说「我帮你清掉 / 我帮你改」，你做不到。需要动手时，明确告诉他去哪个页面操作（目标管理页 / 长期画像页 / 晨间规划页）。`;

// 上下文压缩：不压缩的话，每轮都会把「从第一句到现在的全部消息」发给模型。
// 单轮 400~600 token 估算下，deepseek-chat 的 64K 上下文大约 80~130 轮就爆，
// 爆了不是变慢，是 API 直接 400，而且历史只会更长——整条线程彻底发不出消息。
//
// 触发后：早期消息被压成一条摘要 + 保留最近 N 条原文，替换回 state。
// 所以 checkpoint 里的存储也一起被压住，不会继续 O(n²) 膨胀。
const SUMMARY_PROMPT = `你的任务是从下面这段较早的对话里，提取出继续这段对话所必需的上下文。

这段对话马上会被你提取的内容覆盖，所以只保留最要紧的：
用户说过的事实与近况、他表达过的目标与困扰、你给过的关键判断与建议、已经约定过的事。
不要编造，不要客套，不要输出解释、标题或任何前后缀，只输出摘要正文。

<messages>
需要总结的对话：
{messages}
</messages>`;

function createCompanionAgent() {
  return createAgent({
    model: deepseekModel(),
    tools: [
      getActiveGoalsTool,
      getCompletionStatsTool,
      getRecentHistoryTool,
      getRecentReflectionsTool,
      getGoalProgressTool,
      getProfileFactsTool,
      getVisionTool,
    ],
    systemPrompt: SYSTEM_PROMPT,
    checkpointer: coachCheckpointer(),
    // 放在函数里创建：避免模块加载阶段就要求 DEEPSEEK_API_KEY 存在（构建期可能没有 env）
    middleware: [
      summarizationMiddleware({
        model: deepseekModel(),
        // 12K 是保守阈值：给 system prompt、工具声明和本轮工具返回留足空间
        trigger: { tokens: 12000 },
        // 压缩后保留最近 10 条原文，保证「刚才说的话」不会丢
        keep: { messages: 10 },
        summaryPrompt: SUMMARY_PROMPT,
        summaryPrefix: "【较早对话的摘要】",
      }),
    ],
  });
}

export type CoachMessage = { role: "user" | "assistant"; content: string };

/** 消息内容可能是字符串，也可能是内容块数组，统一抽成纯文本。 */
function messageText(message: BaseMessage): string {
  const content = message.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        const text = (part as { text?: unknown }).text;
        return typeof text === "string" ? text : "";
      })
      .join("");
  }
  return "";
}

function toCoachMessages(messages: BaseMessage[]): CoachMessage[] {
  const result: CoachMessage[] = [];
  for (const m of messages) {
    const type = m.getType();
    if (type !== "human" && type !== "ai") continue;
    // 上下文压缩生成的摘要是 HumanMessage，不滤掉会显示成「用户说的话」
    if (m.additional_kwargs?.lc_source === "summarization") continue;
    const content = messageText(m).trim();
    // 只调用工具、没有正文的 AI 消息不展示给用户
    if (!content) continue;
    result.push({ role: type === "human" ? "user" : "assistant", content });
  }
  return result;
}

/** 读取历史对话（关掉页面再回来要能看到）。 */
export async function getCoachHistory(): Promise<CoachMessage[]> {
  const agent = createCompanionAgent();
  const snapshot = await agent.graph.getState({
    configurable: { thread_id: THREAD_ID },
  });
  const messages = (snapshot.values?.messages ?? []) as BaseMessage[];
  return toCoachMessages(messages);
}

/** 发一条消息给教练，返回回复。历史由 checkpointer 自动维护。 */
export async function chatWithCoach(message: string): Promise<string> {
  const agent = createCompanionAgent();
  const result = await agent.invoke(
    { messages: [{ role: "user", content: message }] },
    { configurable: { thread_id: THREAD_ID } }
  );
  const messages = (result.messages ?? []) as BaseMessage[];
  const reply = toCoachMessages(messages).at(-1);
  if (!reply || reply.role !== "assistant") {
    throw new Error("教练没有返回内容");
  }
  return reply.content;
}

/** 清空这段对话的长期记忆。 */
export async function clearCoachHistory(): Promise<void> {
  await coachCheckpointer().deleteThread(THREAD_ID);
}
