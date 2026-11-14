import { readFileSync } from "node:fs";
export const errors = JSON.parse(
  readFileSync("spec/error-catalog.json", "utf8"),
) as Record<string, { status: number; message: string }>;
export class ApiError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
export const fail = (code: string): never => {
  throw new ApiError(code);
};
