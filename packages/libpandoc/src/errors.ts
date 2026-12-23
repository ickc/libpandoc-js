/** A conversion that failed: `kind` is pandoc's name for the error
 *  ("PandocParseError", "PandocUnknownReaderError", ...), in both engines. */
export class PandocError extends Error {
  readonly kind: string;

  constructor(kind: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PandocError";
    this.kind = kind;
  }
}

/** pandoc's instance stopped in the middle of a call, most likely out of
 *  memory (WebAssembly's 4 GiB). The next asynchronous call that needs
 *  pandoc loads a new one. */
export class StoppedError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "StoppedError";
  }
}

/** An option that can't be, or can't be here. */
export const optionError = (message: string) => new PandocError("PandocOptionError", message);

/** What went wrong with a format, in pandoc's words. */
export const formatError = (format: string, why: string, options?: ErrorOptions) =>
  new PandocError("PandocFormatError", `Error parsing format '${format}': ${why}`, options);

/** An error's message, whatever was thrown. */
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
