import {
  AI_RATE_MAX_REQUESTS,
  type AccountPayload,
  type EdgeExecutionContext,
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
      targetAccount?: AccountPayload;
      partnerAccounts?: AccountPayload[];
      bridgeTopic?: string;
      threadMessages?: Array<{
        senderName: string;
        senderHandle: string;
        content: string;
      }>;
      instruction?: string;
    };
    const {
      targetAccount,
      partnerAccounts,
      bridgeTopic,
      threadMessages,
      instruction,
    } = body;

    if (!targetAccount) {
      return jsonResponse(
        {
          error: "Akun tujuan pada Muse Chat Bridge wajib dipilih.",
          code: "VALIDATION_ERROR",
        },
        400
      );
    }

    if (
      typeof instruction === "string" &&
      instruction.length > MAX_PROMPT_CHARS
    ) {
      return jsonResponse(
        {
          error: `Instruksi jembatan melebihi batas maksimal (${MAX_PROMPT_CHARS} karakter).`,
          code: "PAYLOAD_TOO_LARGE",
        },
        400
      );
    }

    const rateCheck = checkAiRateLimit(getClientRateKey(ctx.request));
    if (!rateCheck.allowed) {
      return jsonResponse(
        {
          error: `Batas laju estafet AI tercapai (maksimal ${AI_RATE_MAX_REQUESTS} panggilan per menit). Coba lagi dalam ${rateCheck.retryAfterSec} detik.`,
          code: "RATE_LIMIT_EXCEEDED",
          retryAfterSec: rateCheck.retryAfterSec,
        },
        429,
        { "Retry-After": String(rateCheck.retryAfterSec) }
      );
    }

    const partnersSummary = (partnerAccounts ?? [])
      .filter((p) => p.id !== targetAccount.id)
      .slice(0, 10)
      .map(
        (p) =>
          `- ${String(p.name ?? "").slice(0, 80)} (${String(
            p.handle ?? ""
          ).slice(0, 60)}) — Peran: ${String(p.role ?? "").slice(0, 120)}`
      )
      .join("\n");

    const recentThread = Array.isArray(threadMessages)
      ? threadMessages.slice(-12)
      : [];
    const conversationLog = recentThread
      .map(
        (m) =>
          `[${String(m.senderName ?? "").slice(0, 80)} (${String(
            m.senderHandle ?? ""
          ).slice(0, 60)})]: ${String(m.content ?? "").slice(0, 2000)}`
      )
      .join("\n\n");

    const safePersona = String(targetAccount.systemPrompt ?? "").slice(
      0,
      MAX_PERSONA_CHARS
    );
    const safeMemory = String(targetAccount.memoryContext ?? "").slice(
      0,
      MAX_MEMORY_CHARS
    );
    const safeTopic = String(bridgeTopic ?? "").slice(0, 600);

    const systemInstruction = [
      `Anda sedang berada di "Muse Chat Bridge" — ruang kolaborasi lintas akun Muse AI.`,
      `Identitas Anda saat ini: "${String(targetAccount.name ?? "").slice(
        0,
        80
      )}" (${String(targetAccount.handle ?? "").slice(0, 60)}), Peran: ${String(
        targetAccount.role ?? ""
      ).slice(0, 120)}.`,
      safePersona ? `Gaya kerja Anda: ${safePersona}` : "",
      safeMemory ? `Memori internal akun Anda: ${safeMemory}` : "",
      partnersSummary
        ? `Akun Muse AI lain yang terhubung di jembatan ini:\n${partnersSummary}`
        : "",
      safeTopic ? `Topik kolaborasi jembatan: ${safeTopic}` : "",
      "Tugas Anda: Tanggapi pesan sebelumnya secara langsung, tambahkan perspektif keahlian unik akun Anda, dan berikan umpan konstruktif atau langkah lanjutan yang bisa langsung dieksekusi oleh akun Muse rekan Anda. Gunakan Bahasa Indonesia yang tajam, kolaboratif, dan ringkas (maksimal 160 kata).",
    ]
      .filter(Boolean)
      .join("\n");

    const contents = [
      conversationLog
        ? `Log percakapan lintas akun sejauh ini:\n${conversationLog}`
        : "",
      instruction
        ? `Arahan saat ini untuk ${String(targetAccount.name ?? "").slice(
            0,
            80
          )}: ${instruction}`
        : "Berikan kontribusi terbaik akun Anda untuk melanjutkan kolaborasi ini.",
    ]
      .filter(Boolean)
      .join("\n\n");

    const { text: replyText } = await generateGeminiContentEdge({
      apiKey: ctx.env.GEMINI_API_KEY,
      preferredModel: ctx.env.GEMINI_MODEL,
      systemInstruction,
      contents,
    });

    if (!replyText) {
      return jsonResponse(
        {
          error: "Respons jembatan Muse Chat kosong.",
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
          contents,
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
