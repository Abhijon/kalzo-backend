import http from "http";
import { env } from "./config/env";
import app from "./app";
import { attachChatWebSocket } from "./lib/chatWs";

const server = http.createServer(app);
attachChatWebSocket(server);

server.listen(env.PORT, () => {
  const baseUrl = `http://localhost:${env.PORT}`;
  console.log(`Kalzo API running on ${baseUrl} (${env.NODE_ENV})`);
  console.log(`API:     ${baseUrl}/api/v1`);
  console.log(`WS chat: ${baseUrl.replace("http", "ws")}/ws/chat`);
  console.log(`Health:  ${baseUrl}/health`);
  console.log(`Docs:    ${baseUrl}/docs`);
});
