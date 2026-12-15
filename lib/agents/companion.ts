// 对话教练 agent：会读你的数据，但每次打开都是新对话。
//
// 和 coach.ts 的区别：
//   coach      —— 一次性生成晨间计划，结构化输出，不保存对话
//   companion  —— 多轮对话（同一次面板会话内多轮），无服务端持久化，
//                 每次回答都基于活跃目标 / 完成度 / 近期记录 / 小结 / 画像 / 愿景
//
// 对话上下文由前端在同一次会话里带着走（history 随请求发回），服务端不落库；
// 关掉面板再打开就是一段全新的对话，旧消息不再加载。

import { createAgent } from "langchain";
import type { BaseMessage } from "@langchain/core/messages";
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
  });
}

// 懒加载单例：避免模块加载阶段就要求 DEEPSEEK_API_KEY 存在（构建期可能没有 env）。
// agent 本身不持有对话状态，对话历史由每次 invoke 传入。
let _agent: ReturnType<typeof createCompanionAgent> | null = null;

function companionAgent() {
  if (!_agent) _agent = createCompanionAgent();
  return _agent;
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
    const content = messageText(m).trim();
    // 只调用工具、没有正文的 AI 消息不展示给用户
    if (!content) continue;
    result.push({ role: type === "human" ? "user" : "assistant", content });
  }
  return result;
}

// 同一次会话里随请求带回来的历史消息上限，防止上下文无限膨胀
const MAX_HISTORY_MESSAGES = 16;
const MAX_MESSAGE_CHARS = 2000;

/**
 * 发一条消息给教练，返回回复。
 * 不依赖服务端会话状态：history 由前端带上本次打开面板以来的消息，每次调用独立完成。
 */
export async function chatWithCoach(
  message: string,
  history: CoachMessage[] = []
): Promise<string> {
  const agent = companionAgent();
  const prior = history
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string"
    )
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }));

  const result = await agent.invoke({
    messages: [...prior, { role: "user", content: message }],
  });
  const messages = (result.messages ?? []) as BaseMessage[];
  const reply = toCoachMessages(messages).at(-1);
  if (!reply || reply.role !== "assistant") {
    throw new Error("教练没有返回内容");
  }
  return reply.content;
}
