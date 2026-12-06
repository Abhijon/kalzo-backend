import type { Server as HttpServer } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { prisma } from "./prisma";
import { verifyToken } from "./jwt";

type ClientMeta = {
  userId: string;
  rooms: Set<string>;
};

const clients = new WeakMap<WebSocket, ClientMeta>();
/** conversationId → set of sockets currently joined */
const rooms = new Map<string, Set<WebSocket>>();
/** userId → sockets (any room / connected) */
const userSockets = new Map<string, Set<WebSocket>>();

function trackUser(userId: string, ws: WebSocket) {
  let set = userSockets.get(userId);
  if (!set) {
    set = new Set();
    userSockets.set(userId, set);
  }
  set.add(ws);
}

function untrackUser(userId: string, ws: WebSocket) {
  const set = userSockets.get(userId);
  if (!set) return;
  set.delete(ws);
  if (!set.size) userSockets.delete(userId);
}

function joinRoom(conversationId: string, ws: WebSocket) {
  let set = rooms.get(conversationId);
  if (!set) {
    set = new Set();
    rooms.set(conversationId, set);
  }
  set.add(ws);
  clients.get(ws)?.rooms.add(conversationId);
}

function leaveRoom(conversationId: string, ws: WebSocket) {
  rooms.get(conversationId)?.delete(ws);
  if (rooms.get(conversationId)?.size === 0) rooms.delete(conversationId);
  clients.get(ws)?.rooms.delete(conversationId);
}

function leaveAll(ws: WebSocket) {
  const meta = clients.get(ws);
  if (!meta) return;
  for (const id of [...meta.rooms]) leaveRoom(id, ws);
}

function sendJson(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export type ChatMessageEvent = {
  id: string;
  conversationId: string;
  senderUserId: string;
  body: string;
  imagePath?: string | null;
  imageUrl?: string | null;
  mediaMime?: string | null;
  media?: Array<{ path: string; mime: string; url: string }>;
  createdAt: string;
};

export type ChatSeenEvent = {
  conversationId: string;
  userId: string;
  seenAt: string;
  seenMessageId?: string;
};

/** True if this user currently has a socket joined to the conversation room. */
export function isUserInConversationRoom(userId: string, conversationId: string): boolean {
  const sockets = userSockets.get(userId);
  if (!sockets?.size) return false;
  const room = rooms.get(conversationId);
  if (!room?.size) return false;
  for (const ws of sockets) {
    if (room.has(ws)) return true;
  }
  return false;
}

/** Broadcast a new message to everyone currently in the conversation room. */
export function broadcastChatMessage(message: ChatMessageEvent) {
  const room = rooms.get(message.conversationId);
  if (!room?.size) return;
  const payload = JSON.stringify({ type: "message:new", message });
  for (const ws of room) {
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

/** Broadcast read receipt to other participants currently in the room. */
export function broadcastChatSeen(event: ChatSeenEvent) {
  const room = rooms.get(event.conversationId);
  if (!room?.size) return;
  const payload = JSON.stringify({ type: "message:seen", ...event });
  for (const ws of room) {
    const meta = clients.get(ws);
    if (!meta || meta.userId === event.userId) continue;
    if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }
}

/** Relay typing indicator to other sockets in the room (not the sender). */
function broadcastTyping(
  conversationId: string,
  userId: string,
  type: "typing:start" | "typing:stop",
  except: WebSocket,
) {
  const room = rooms.get(conversationId);
  if (!room?.size) return;
  const payload = JSON.stringify({ type, conversationId, userId });
  for (const peer of room) {
    if (peer === except) continue;
    if (peer.readyState === WebSocket.OPEN) peer.send(payload);
  }
}

export function attachChatWebSocket(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: "/ws/chat" });

  wss.on("connection", (ws, req) => {
    try {
      const url = new URL(req.url || "", "http://localhost");
      const token = url.searchParams.get("token") || "";
      if (!token) {
        ws.close(4401, "Missing token");
        return;
      }
      const payload = verifyToken(token);
      const meta: ClientMeta = { userId: payload.id, rooms: new Set() };
      clients.set(ws, meta);
      trackUser(payload.id, ws);
      sendJson(ws, { type: "connected", userId: payload.id });
    } catch {
      ws.close(4401, "Invalid token");
      return;
    }

    ws.on("message", async (raw) => {
      const meta = clients.get(ws);
      if (!meta) return;
      let data: { type?: string; conversationId?: string };
      try {
        data = JSON.parse(String(raw));
      } catch {
        return;
      }
      const conversationId = String(data.conversationId || "").trim();
      if (!conversationId) return;

      if (data.type === "join") {
        try {
          const allowed = await prisma.conversation.findFirst({
            where: {
              id: conversationId,
              OR: [
                { customerUserId: meta.userId },
                { artistUserId: meta.userId },
              ],
            },
            select: { id: true },
          });
          if (!allowed) {
            sendJson(ws, {
              type: "error",
              conversationId,
              message: "Not authorized for this conversation",
            });
            return;
          }
          joinRoom(conversationId, ws);
          sendJson(ws, { type: "joined", conversationId });
        } catch {
          sendJson(ws, {
            type: "error",
            conversationId,
            message: "Unable to join conversation",
          });
        }
        return;
      }
      if (data.type === "leave") {
        broadcastTyping(conversationId, meta.userId, "typing:stop", ws);
        leaveRoom(conversationId, ws);
        sendJson(ws, { type: "left", conversationId });
        return;
      }
      if (data.type === "typing:start" || data.type === "typing:stop") {
        // Only relay if this socket has joined the room
        if (!meta.rooms.has(conversationId)) return;
        broadcastTyping(conversationId, meta.userId, data.type, ws);
      }
    });

    ws.on("close", () => {
      const meta = clients.get(ws);
      if (!meta) return;
      for (const conversationId of [...meta.rooms]) {
        broadcastTyping(conversationId, meta.userId, "typing:stop", ws);
      }
      leaveAll(ws);
      untrackUser(meta.userId, ws);
      clients.delete(ws);
    });
  });

  console.log("[chat-ws] listening on /ws/chat");
  return wss;
}
