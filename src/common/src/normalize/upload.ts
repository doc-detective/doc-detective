import { applyDefaults, listClasses } from "./helpers.js";

// Always an object (ADR 01254). `path` stays a string or a list, as authored.
export default function upload(value: any, _path: string, literal: boolean): any {
  return applyDefaults(listClasses(structuredClone(value), literal), "upload");
}
