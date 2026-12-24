import Anthropic from "@anthropic-ai/sdk";
import { waitUntil } from "@vercel/functions";
import { blobStore } from "./store.js";
import { createApp } from "./app.js";

export const app = createApp({
  store: process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID ? blobStore() : null,
  client: process.env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 45_000, maxRetries: 1 }) : null,
  env: process.env, waitUntil
});
