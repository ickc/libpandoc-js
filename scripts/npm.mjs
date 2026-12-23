import { execFileSync } from "node:child_process";

/** Whether npm has a version that `NAME@RANGE` asks for. Any failure but
 *  "not found" is one. */
export function onNpm(spec) {
  try {
    return execFileSync("npm", ["view", spec, "version"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim() !== "";
  } catch (e) {
    if (/\bE404\b/.test(String(e.stderr))) return false;
    throw e;
  }
}
