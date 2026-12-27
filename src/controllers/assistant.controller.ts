import type { Request, Response } from "express";
import * as assistantService from "../services/assistant.service";
import { assertAssistantQuota } from "../utils/assistantRateLimit";
import { sendSuccess } from "../utils/response";

type ChatBody = {
  messages: assistantService.AssistantTurn[];
  page?: string;
};

/** POST /support/assistant/chat — works logged in or out (optionalAuthenticate). */
export async function chat(req: Request, res: Response) {
  assertAssistantQuota(req.user?.id ?? `ip:${req.ip}`);

  const { messages, page } = req.body as ChatBody;
  const result = await assistantService.reply({
    messages,
    role: req.user?.role,
    page,
  });

  sendSuccess(res, result);
}
