import {
  AI_RATE_MAX_REQUESTS,
  type EdgeExecutionContext,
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
      transcript?: string;
      contextHint?: string;
      projectHint?: string;
    };
    const { transcript, contextHint, projectHint } = body;

    if (!transcript || typeof transcript !== "string" || !transcript.trim()) {
      return jsonResponse(
        {
          error:
            "Transkrip percakapan atau hasil kerja wajib diisi untuk diekstrak.",
          code: "VALIDATION_ERROR",
        },
        400
      );
    }

    if (transcript.length > MAX_PROMPT_CHARS) {
      return jsonResponse(
        {
          error: `Teks sumber melebihi batas maksimal (${MAX_PROMPT_CHARS} karakter).`,
          code: "PAYLOAD_TOO_LARGE",
        },
        400
      );
    }

    const rateCheck = checkAiRateLimit(getClientRateKey(ctx.request));
    if (!rateCheck.allowed) {
      return jsonResponse(
        {
          error: `Batas laju ekstraksi AI tercapai (maksimal ${AI_RATE_MAX_REQUESTS} panggilan per menit). Coba lagi dalam ${rateCheck.retryAfterSec} detik.`,
          code: "RATE_LIMIT_EXCEEDED",
          retryAfterSec: rateCheck.retryAfterSec,
        },
        429,
        { "Retry-After": String(rateCheck.retryAfterSec) }
      );
    }

    const rawHint =
      typeof contextHint === "string" && contextHint.trim()
        ? contextHint
        : typeof projectHint === "string"
          ? projectHint
          : "";
    const safeHint = rawHint.trim().slice(0, 1200);

    const systemInstruction = [
      "Anda adalah Arsitek Rekayasa Utama di MuseHub Shared Engineering Cortex.",
      "Tugas Anda: Ekstrak intisari teknis, standar arsitektur, aturan alur kerja, dan pelajaran penting dari transkrip percakapan atau hasil kerja akun Muse AI agar dapat diwariskan ke proyek dan akun baru.",
      "Gunakan Bahasa Indonesia yang padat, presisi, dan langsung siap diterapkan (poin-poin singkat diawali tanda '-').",
      "Batasi panjang setiap bagian: summary <= 320 karakter, architecturePatterns <= 460 karakter, workflowRules <= 400 karakter, lessonsLearned <= 400 karakter.",
    ].join("\n");

    const promptContents = [
      safeHint ? `Konteks Akun / Proyek Sumber:\n${safeHint}` : "",
      `Transkrip / Output yang Akan Diekstrak:\n${transcript.trim()}`,
    ]
      .filter(Boolean)
      .join("\n\n");

    const { text: rawJson } = await generateGeminiContentEdge({
      apiKey: ctx.env.GEMINI_API_KEY,
      preferredModel: ctx.env.GEMINI_MODEL,
      systemInstruction,
      contents: promptContents,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          suggestedName: {
            type: "STRING",
            description:
              "Usulan nama singkat kapsul pola proyek (maksimal 60 karakter).",
          },
          summary: {
            type: "STRING",
            description:
              "Ringkasan 1-2 kalimat mengenai tujuan dan ruang lingkup pola proyek.",
          },
          architecturePatterns: {
            type: "STRING",
            description:
              "Daftar poin pola arsitektur, modularitas, atau struktur data yang terbukti efektif.",
          },
          workflowRules: {
            type: "STRING",
            description:
              "Daftar poin aturan alur kerja, kolaborasi lintas akun, atau standar validasi.",
          },
          lessonsLearned: {
            type: "STRING",
            description:
              "Daftar poin pelajaran penting, pencegahan bug/regresi, atau batasan sistem.",
          },
        },
        required: [
          "suggestedName",
          "summary",
          "architecturePatterns",
          "workflowRules",
          "lessonsLearned",
        ],
      },
    });

    if (!rawJson) {
      return jsonResponse(
        {
          error: "Model ekstraksi mengembalikan respons kosong.",
          code: "EMPTY_RESPONSE",
        },
        502
      );
    }

    let parsedPattern: Record<string, unknown>;
    try {
      const cleanedJson = rawJson
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
      parsedPattern = JSON.parse(cleanedJson) as Record<string, unknown>;
    } catch {
      return jsonResponse(
        {
          error: "Gagal mengurai struktur JSON hasil ekstraksi pola.",
          code: "PARSE_ERROR",
        },
        502
      );
    }

    const pattern = {
      suggestedName: String(parsedPattern.suggestedName ?? "Kapsul Pola Baru")
        .trim()
        .slice(0, 80),
      summary: String(parsedPattern.summary ?? "").trim().slice(0, 380),
      architecturePatterns: String(parsedPattern.architecturePatterns ?? "")
        .trim()
        .slice(0, 520),
      workflowRules: String(parsedPattern.workflowRules ?? "")
        .trim()
        .slice(0, 450),
      lessonsLearned: String(parsedPattern.lessonsLearned ?? "")
        .trim()
        .slice(0, 450),
    };

    return jsonResponse({
      pattern,
      distilled: pattern,
      usage: {
        estimatedTokens: estimateTokenCount(
          systemInstruction,
          promptContents,
          rawJson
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
