export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    /** Optional machine-readable code so the frontend can branch (e.g. redirect to signup). */
    public readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
