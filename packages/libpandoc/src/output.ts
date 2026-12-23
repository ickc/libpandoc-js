// The type of an output, from the format when it is written as a literal.

import type { BINARY, Options } from "./options.ts";

type Name = (typeof BINARY)[number];
type Written = Name | `pandoc:${Name}`;

/** A format, when one is named. */
export type Named = string | null | undefined;

/** Options whose format, `to` or pandoc's other name for it, is `T`. */
export type Writing<T> = Options & { to?: T; writer?: T };

/** Bytes for pandoc's binary formats, a string for the others; either for a
 *  format that is just a `string`. `Else` is the format where there is none. */
export type Output<Format, Else = undefined> = Format extends string
  ? string extends Format ? string | Uint8Array
    : Lowercase<Format> extends Written | `${Written}${"+" | "-"}${string}` ? Uint8Array : string
  : Else extends string ? Output<Else> : string;
