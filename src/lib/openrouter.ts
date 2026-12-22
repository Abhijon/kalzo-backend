import { env } from "../config/env";
import { ApiError } from "../utils/apiError";

/** OpenAI-compatible chat message, as OpenRouter's /chat/completions expects. */
export type ChatRole = "system" | "user" | "assistant";
export type ChatMessage = { role: ChatRole; content: string };

type CompletionResponse = {
  choices?: { message?: { content?: string | null }; finish_reason?: string | null }[];
  error?: { message?: string; code?: number | string };
};

const TIMEOUT_MS = 30_000;

const UNAVAILABLE =
  "The Kalzo assistant isn't available right now. Please raise a ticket on Kalzo Desk or contact us directly.";
const FAILED =
  "The assistant couldn't answer just now. Please try again, or raise a ticket on Kalzo Desk.";

export function isOpenRouterConfigured(): boolean {
  return Boolean(env.OPENROUTER_API_KEY && env.OPENROUTER_MODEL);
}

/** Some reasoning models (e.g. Qwen3) prepend <think>…</think>; users must never see it. */
function stripReasoning(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<\/?think>/gi, "").trim();
}

/**
 * POST {OPENROUTER_BASE_URL}/chat/completions — returns the assistant's text.
 * Vendor errors are logged server-side and mapped to friendly messages for the frontend.
 */
export async function createChatCompletion(
  messages: ChatMessage[],
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  if (!env.OPENROUTER_API_KEY || !env.OPENROUTER_MODEL) {
    throw new ApiError(503, UNAVAILABLE, "ASSISTANT_UNAVAILABLE");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${env.OPENROUTER_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        // Optional OpenRouter attribution headers
        ...(env.FRONTEND_URL ? { "HTTP-Referer": env.FRONTEND_URL } : {}),
        "X-Title": "Kalzo",
      },
      body: JSON.stringify({
        model: env.OPENROUTER_MODEL,
        messages,
        max_tokens: opts.maxTokens ?? 500,
        temperature: opts.temperature ?? 0.3,
        // Support answers are short and factual. Without this, reasoning models spend the whole
        // token budget "thinking" and return empty content. Models without reasoning ignore it.
        reasoning: { enabled: false },
      }),
      signal: controller.signal,
    });
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    console.error("[openrouter] request failed:", aborted ? "timeout" : err);
    throw new ApiError(
      aborted ? 504 : 502,
      aborted ? "The assistant took too long to reply. Please try again." : FAILED,
      "ASSISTANT_FAILED",
    );
  } finally {
    clearTimeout(timer);
  }

  const raw = await res.text();
  let json: CompletionResponse | null = null;
  try {
    json = raw ? (JSON.parse(raw) as CompletionResponse) : null;
  } catch {
    json = null;
  }

  if (!res.ok || json?.error) {
    console.error("[openrouter]", res.status, json?.error?.message ?? raw.slice(0, 300));
    if (res.status === 429) {
      throw new ApiError(
        503,
        "The assistant is busy right now. Please try again in a minute.",
        "ASSISTANT_BUSY",
      );
    }
    // 401/402/403 = bad key or no credits: an ops problem, not the user's.
    throw new ApiError(502, FAILED, "ASSISTANT_FAILED");
  }

  const content = stripReasoning(json?.choices?.[0]?.message?.content ?? "");
  if (!content) {
    console.error("[openrouter] empty completion", raw.slice(0, 300));
    throw new ApiError(502, FAILED, "ASSISTANT_FAILED");
  }
  return content;
}
