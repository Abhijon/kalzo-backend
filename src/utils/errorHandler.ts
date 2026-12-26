import type { NextFunction, Request, Response } from "express";
import { ApiError } from "./apiError";

export function notFound(req: Request, _res: Response, next: NextFunction) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
}

function prismaCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    return (err as { code?: string }).code;
  }
  return undefined;
}

function isPrismaUniqueViolation(err: unknown): boolean {
  return prismaCode(err) === "P2002";
}

/** Columns / constraint names behind a unique violation (classic engine or driver adapter). */
function uniqueViolationFields(err: unknown): string[] {
  const meta = (err as { meta?: Record<string, unknown> }).meta ?? {};
  const out: string[] = [];
  const add = (v: unknown) => {
    if (Array.isArray(v)) v.forEach((x) => typeof x === "string" && out.push(x));
    else if (typeof v === "string") out.push(v);
  };
  add(meta.target);
  const adapter = meta.driverAdapterError as
    | { cause?: { constraint?: { fields?: unknown; index?: unknown } } }
    | undefined;
  add(adapter?.cause?.constraint?.fields);
  add(adapter?.cause?.constraint?.index);
  return out;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ApiError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      ...(err.code ? { code: err.code } : {}),
    });
    return;
  }

  if (err instanceof SyntaxError && "type" in err && err.type === "entity.parse.failed") {
    res.status(400).json({ success: false, message: "Request body is not valid JSON" });
    return;
  }

  // Neon scale-to-zero / brief network blip
  if (prismaCode(err) === "P1001") {
    res.status(503).json({
      success: false,
      message: "Database is waking up or unreachable. Retry in a few seconds.",
    });
    return;
  }

  if (isPrismaUniqueViolation(err)) {
    // Race: two signups with the same email can hit the unique index. Only say "email"
    // when the clash really is on email — any other duplicate gets a neutral 409.
    if (uniqueViolationFields(err).some((f) => /email/i.test(f))) {
      res.status(409).json({
        success: false,
        message:
          "An account with this email already exists. Please log in, or use a different email to sign up.",
        code: "EMAIL_ALREADY_REGISTERED",
      });
      return;
    }
    console.warn("[unique-violation]", (err as { meta?: unknown }).meta);
    res.status(409).json({
      success: false,
      message: "This already exists.",
      code: "DUPLICATE",
    });
    return;
  }

  console.error(err);
  res.status(500).json({ success: false, message: "Something went wrong" });
}
