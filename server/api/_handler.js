// Shared handler for the Vercel functions. One per warm instance; the hourly
// limit is per instance, which is fine for a pilot (see README).
import Anthropic from "@anthropic-ai/sdk";
import { createHandler, optionsFromEnv } from "../server.js";

let handler;
export function getHandler() {
  handler ??= createHandler({ client: new Anthropic(), ...optionsFromEnv() });
  return handler;
}
