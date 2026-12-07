/** Fehler, die als verständliche Meldung (Du-Form) bei der Person ankommen. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
  }
}
