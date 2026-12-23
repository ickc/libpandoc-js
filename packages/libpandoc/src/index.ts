/** pandoc for JavaScript: see DESIGN.md. Being built. */

/** A conversion that failed: `kind` is pandoc's name for the error
 *  ("PandocParseError", "PandocUnknownReaderError", ...), in both engines. */
export class PandocError extends Error {
  readonly kind: string;

  constructor(kind: string, message: string) {
    super(message);
    this.name = "PandocError";
    this.kind = kind;
  }
}
