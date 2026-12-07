// lib/groqSse.ts
// Helpers for validating chat history/images and streaming Groq completions as SSE.

import { NextResponse } from "next/server";
import { codeFromStatus } from "@/lib/errorTypes";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export const TEXT_MODEL = "openai/gpt-oss-120b";

// Ignore deprecated vision model IDs if an older value remains in env config
const DEPRECATED_VISION_MODELS = [
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
];
const envVision = (process.env.GROQ_VISION_MODEL || "").trim();
export const VISION_MODEL =
  envVision && !DEPRECATED_VISION_MODELS.includes(envVision)
    ? envVision
    : "qwen/qwen3.8-27b";

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/** Sanitizes and trims conversation history to the allowed turn and character limits. */
export function cleanHistory(
  raw: unknown,
  maxTurns = 12,
  maxChars = 3000
): ChatTurn[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (m: any) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim()
    )
    .slice(-maxTurns)
    .map((m: any) => ({
      role: m.role as "user" | "assistant",
      content: String(m.content).slice(0, maxChars),
    }));
}

const IMAGE_DATA_URL_RE =
  /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/;

/** Returns the image data URL if valid and within size limits, otherwise null. */
export function validImage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Stay below Groq's 4 MB base64 cap and serverless request body limits
  if (value.length > 4_000_000) return null;
  return IMAGE_DATA_URL_RE.test(value) ? value : null;
}

interface StreamOptions {
  model: string;
  messages: any[];
  temperature?: number;
  maxTokens?: number;
  reasoning?: "low" | "medium" | "high";
  timeoutMs?: number;
}

/** Proxies a streaming Groq chat completion to the client as SSE events. */
export async function streamGroq(opts: StreamOptions): Promise<Response> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ code: "unknown" }, { status: 500 });
  }

  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.4,
    max_tokens: opts.maxTokens ?? 2000,
    stream: true,
  };

  if (opts.model.startsWith("openai/gpt-oss") && opts.reasoning) {
    body.reasoning_effort = opts.reasoning;
  }
  if (opts.model.startsWith("qwen/")) {
    body.reasoning_effort = "none";
  }

  let upstream: Response;
  try {
    upstream = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 50_000),
    });
  } catch (err: any) {
    return NextResponse.json(
      { code: err?.name === "TimeoutError" ? "timeout" : "ai_busy" },
      { status: 502 }
    );
  }

  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => "");
    console.error("Groq stream error:", upstream.status, errText.slice(0, 400));
    return NextResponse.json(
      { code: codeFromStatus(upstream.status) },
      { status: upstream.status || 500 }
    );
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstream.body.getReader();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) =>
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
        );

      let buffer = "";
      let sentChars = 0;
      let failed = false;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const raw = trimmed.slice(5).trim();
            if (!raw || raw === "[DONE]") continue;

            try {
              const delta = JSON.parse(raw).choices?.[0]?.delta?.content;
              if (delta) {
                sentChars += delta.length;
                send({ type: "chunk", content: delta });
              }
            } catch {
              // Ignore partial JSON frames across chunks
            }
          }
        }
      } catch {
        failed = true;
        try {
          send({ type: "stream_error" });
        } catch {
          // Stream already closed
        }
      } finally {
        try {
          if (!failed) {
            if (sentChars === 0) {
              send({
                type: "chunk",
                content:
                  "I couldn't generate a response this time. Please try again.",
              });
            }
            send({ type: "done" });
          }
          controller.close();
        } catch {
          // Controller already closed
        }
      }
    },
    cancel() {
      reader.cancel().catch(() => {});
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}