import fs from "fs";
import path from "path";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getMessaging, type Messaging } from "firebase-admin/messaging";
import { env } from "../config/env";

type ServiceAccountJson = {
  project_id?: string;
  client_email?: string;
  private_key?: string;
};

let app: App | null | undefined;
let messaging: Messaging | null | undefined;

function loadServiceAccount(): ServiceAccountJson | null {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
      console.log("[firebase] Loading credentials from FIREBASE_SERVICE_ACCOUNT_JSON");
      return JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON) as ServiceAccountJson;
    } catch {
      console.warn("[firebase] FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON");
      return null;
    }
  }
  if (env.FIREBASE_SERVICE_ACCOUNT_PATH) {
    const resolved = path.isAbsolute(env.FIREBASE_SERVICE_ACCOUNT_PATH)
      ? env.FIREBASE_SERVICE_ACCOUNT_PATH
      : path.resolve(process.cwd(), env.FIREBASE_SERVICE_ACCOUNT_PATH);
    console.log("[firebase] Looking for service account at:", resolved);
    if (!fs.existsSync(resolved)) {
      console.warn(`[firebase] Service account file not found: ${resolved}`);
      return null;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(resolved, "utf8")) as ServiceAccountJson;
      console.log("[firebase] Service account loaded. project_id=", parsed.project_id);
      return parsed;
    } catch {
      console.warn("[firebase] Failed to parse service account file");
      return null;
    }
  }
  console.warn(
    "[firebase] No FIREBASE_SERVICE_ACCOUNT_PATH or FIREBASE_SERVICE_ACCOUNT_JSON set",
  );
  return null;
}

function ensureApp(): App | null {
  if (app !== undefined) return app;

  const creds = loadServiceAccount();
  if (!creds?.project_id || !creds.client_email || !creds.private_key) {
    console.warn("[firebase] Admin NOT configured — push sends will be skipped");
    app = null;
    return null;
  }

  const existing = getApps();
  if (existing.length) {
    app = existing[0]!;
    console.log("[firebase] Reusing existing Admin app");
    return app;
  }

  app = initializeApp({
    credential: cert({
      projectId: creds.project_id,
      clientEmail: creds.client_email,
      privateKey: creds.private_key,
    }),
  });
  console.log("[firebase] Admin app initialized for project", creds.project_id);
  return app;
}

export function getFirebaseMessaging(): Messaging | null {
  if (messaging !== undefined) return messaging;
  const a = ensureApp();
  if (!a) {
    messaging = null;
    return null;
  }
  messaging = getMessaging(a);
  return messaging;
}

export function isFirebaseConfigured(): boolean {
  return Boolean(ensureApp());
}
