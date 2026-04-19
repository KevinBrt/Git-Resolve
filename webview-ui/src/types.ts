// Parser types are shared with the extension via ./shared/parser.
export type {
  LineType,
  ParsedLine,
  ConflictBlock,
  ParseResult,
} from "./shared/parser";

import type { ParseResult } from "./shared/parser";

// Message protocol
export type ExtensionMessage = {
  type: "init";
  payload: ParseResult;
  fileName: string;
  filePath: string;
  languageId: string;
};
export type WebviewMessage =
  | { type: "ready" }
  | { type: "apply"; content: string }
  | { type: "cancel" };

export interface ConflictSession {
  data: ParseResult;
  fileName: string;
  filePath: string;
  languageId: string;
}
