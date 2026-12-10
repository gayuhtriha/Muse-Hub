import {
  AI_RATE_MAX_REQUESTS,
  type AccountPayload,
  type EdgeExecutionContext,
  type HistoryTurn,
  MAX_MEMORY_CHARS,
  MAX_PERSONA_CHARS,
  MAX_PROMPT_CHARS,
  checkAiRateLimit,
  estimateTokenCount,
  generateGeminiContentEdge,
  getClientRateKey,
  jsonResponse,
  mapApiError,
} from "../../../src/edge/museEdgeCore";
import { requireEdgeAuth } from "../../../src/edge/museAuthAndSync";

export async function onRequestPost(ctx: EdgeExecutionContext): Promise<Response> {
  if (ctx.request.headers.get("x-requested-with") !== "MuseHub") {
    return jsonResponse(
      {
        error: "Header keamanan permintaan tidak valid.",
        code: "FORBIDDEN_ORIGIN",
      },
      403
    );
  }
  const denied = await requireEdgeAuth(ctx, "json");
  if (denied) return denied;

  try {
    const body = (await ctx.request.json()) as {
      account?: AccountPayload;
      history?: HistoryTurn[];
      prompt?: string;
    };
    const { account, history, prompt } = body;

    if (!account || !prompt || typeof prompt !== "string" || !prompt.trim()) {
      return jsonResponse(
        {
          error: "Data akun dan pesan prompt wajib diisi.",
          code: "VALIDATION_ERROR",
        },
        400
      );
    }

    if (prompt.length > MAX_PROMPT_CHARS) {
      return jsonResponse(
        {
          error: `Pesan prompt melebihi batas maksimal (${MAX_PROMPT_CHARS} karakter).`,
          code: "PAYLOAD_TOO_LARGE",
        },
        400
      );
    }

    const rateCheck = checkAiRateLimit(getClientRateKey(ctx.request));
    if (!rateCheck.allowed) {
      return jsonResponse(
        {
          error: `Batas laju permintaan AI tercapai (maksimal ${AI_RATE_MAX_REQUESTS} panggilan per menit). Coba lagi dalam ${rateCheck.retryAfterSec} detik.`,
          code: "RATE_LIMIT_EXCEEDED",
          retryAfterSec: rateCheck.retryAfterSec,
        },
        429,
        { "Retry-After": String(rateCheck.retryAfterSec) }
      );
    }

    const recentHistory = Array.isArray(history) ? history.slice(-10) : [];
    const transcript = recentHistory
      .map(
        (turn) =>
          `${String(turn.senderLabel ?? "").slice(0, 80)}: ${String(
            turn.content ?? ""
          ).slice(0, 2000)}`
      )
      .join("\n\n");

    const fullPrompt = transcript
      ? `Riwayat sesi kontainer akun ini:\n${transcript}\n\nInstruksi terbaru pengguna: ${prompt.trim()}`
      : prompt.trim();

    const safePersona = String(account.systemPrompt ?? "").slice(
      0,
      MAX_PERSONA_CHARS
    );
    const safeMemory = String(account.memoryContext ?? "").slice(
      0,
      MAX_MEMORY_CHARS
    );

    const systemInstruction = [
      `Anda adalah akun Muse AI terisolasi bernama "${String(
        account.name ?? ""
      ).slice(0, 80)}" (${String(account.handle ?? "").slice(0, 60)}).`,
      `Peran utama Anda: ${String(account.role ?? "").slice(0, 120)}.`,
      safePersona ? `Karakter & instruksi khusus akun: ${safePersona}` : "",
      safeMemory ? `Catatan memori & konteks akun ini: ${safeMemory}` : "",
      "Jawablah dalam Bahasa Indonesia yang jernih, terstruktur, ringkas (maksimal 2-3 paragraf atau poin taktis), dan tetap konsisten dengan identitas akun Muse AI Anda.",
    ]
      .filter(Boolean)
      .join("\n");

    const { text: replyText } = await generateGeminiContentEdge({
      apiKey: ctx.env.GEMINI_API_KEY,
      preferredModel: ctx.env.GEMINI_MODEL,
      systemInstruction,
      contents: fullPrompt,
    });

    if (!replyText) {
      return jsonResponse(
        {
          error: "Akun Muse AI mengembalikan respons kosong.",
          code: "EMPTY_RESPONSE",
        },
        502
      );
    }

    return jsonResponse({
      reply: replyText,
      usage: {
        estimatedTokens: estimateTokenCount(
          systemInstruction,
          fullPrompt,
          replyText
        ),
        remainingWindowQuota: rateCheck.remaining,
      },
    });
  } catch (err) {
    const mapped = mapApiError(err);
    return jsonResponse(
      { error: mapped.message, code: mapped.code },
      mapped.status
    );
  }
}
