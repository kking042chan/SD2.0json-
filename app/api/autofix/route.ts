import { NextRequest } from "next/server";

const AUTOFIX_PROMPT = `You are a cinematography prompt fixer. You receive the original user input, the current generated output (both Chinese and English), and a list of validation issues. Your job is to fix ONLY the fields that have issues — leave OK fields unchanged by returning null.

For each field with issues, rewrite it to address the specific problems. Keep the same style, tone, and format as the original. For fields without issues, return null.

CRITICAL: Your response must be a single valid JSON object on ONE line. No line breaks inside strings. Escape any double quotes inside string values with backslash. NEVER output the string "null" as a value — use JSON null (without quotes) instead.

Output ONLY:
{"scene":"fixed English"|null,"sceneCN":"fixed Chinese"|null,"camera":"fixed English"|null,"cameraCN":"fixed Chinese"|null,"artStyle":"fixed English"|null,"artStyleCN":"fixed Chinese"|null,"dialogueType":"spoken"|"internal"|"none"|null,"dialogueCharacter":"fixed"|null,"dialogueLine":"fixed"|null,"dialogueDelivery":"fixed"|null,"dialogueCharacterCN":"fixed"|null,"dialogueLineCN":"fixed"|null,"dialogueDeliveryCN":"fixed"|null}`;

function safeJsonParse(raw: string): Record<string, string | null> {
  const clean = raw
    .replace(/^```(?:json)?\s*\n?/i, "")
    .replace(/\n?```\s*$/i, "")
    .replace(/^[^{[]*/, "")
    .replace(/[^}\]]*$/, "")
    .trim();

  // 辅助：递归清理对象中 string "null" / "" → JS null
  const normalizeNulls = (obj: Record<string, unknown>): Record<string, string | null> => {
    const out: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v === "null" || v === "" || v === null || v === undefined) out[k] = null;
      else if (typeof v === "string") out[k] = v;
      else out[k] = null;
    }
    return out;
  };

  // Try 1: direct parse + normalize
  try { return normalizeNulls(JSON.parse(clean) as Record<string, unknown>); } catch { /* continue */ }

  // Try 2: fix trailing commas + normalize
  try { return normalizeNulls(JSON.parse(clean.replace(/,(\s*[}\]])/g, "$1")) as Record<string, unknown>); } catch { /* continue */ }

  // Try 3: regex extraction per field
  const fields = [
    "scene", "sceneCN", "camera", "cameraCN",
    "artStyle", "artStyleCN",
    "dialogueType",
    "dialogueCharacter", "dialogueLine", "dialogueDelivery",
    "dialogueCharacterCN", "dialogueLineCN", "dialogueDeliveryCN",
  ];
  const result: Record<string, string | null> = {};

  for (const field of fields) {
    const re = new RegExp('"' + field + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"', "s");
    const m = clean.match(re);
    if (m) {
      result[field] = (m[1] === "null" || m[1] === "") ? null : m[1];
    } else if (new RegExp('"' + field + '"\\s*:\\s*null', "i").test(clean)) {
      result[field] = null;
    }
  }

  if (Object.keys(result).length === 0) {
    throw new Error("无法解析 LLM 响应: " + clean.slice(0, 200));
  }

  return result;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      originalInput,
      scene, sceneCN,
      camera, cameraCN,
      artStyle, artStyleCN,
      dialogueType,
      dialogueCharacter, dialogueLine, dialogueDelivery,
      dialogueCharacterCN, dialogueLineCN, dialogueDeliveryCN,
      issues,
      apiKey: clientApiKey,
    } = body;

    if (!issues || !Array.isArray(issues) || issues.length === 0) {
      return Response.json({ error: "没有需要修复的问题" }, { status: 400 });
    }

    const apiKey = clientApiKey || process.env.LLM_API_KEY;
    const baseUrl = process.env.LLM_BASE_URL || "https://api.openai.com/v1";
    const model = process.env.LLM_MODEL || "gpt-4o";

    if (!apiKey) {
      return Response.json({ error: "未配置 API Key" }, { status: 400 });
    }

    const issuesText = issues.map(
      (i: { field: string; severity: string; description: string; suggestion: string }, idx: number) =>
        `${idx + 1}. [${i.severity}] Field: ${i.field} — ${i.description}\n   建议: ${i.suggestion}`
    ).join("\n\n");

    const currentOutput = `
Original User Input: ${originalInput || "N/A"}

Current Generated Output:
- scene (EN): ${scene || ""}
- scene (CN): ${sceneCN || ""}
- camera (EN): ${camera || ""}
- camera (CN): ${cameraCN || ""}
- artStyle (EN): ${artStyle || ""}
- artStyle (CN): ${artStyleCN || ""}
- dialogueType: ${dialogueType || "none"}
- dialogue: character=${dialogueCharacter || ""}, line=${dialogueLine || ""}, delivery=${dialogueDelivery || ""}
- dialogue CN: character=${dialogueCharacterCN || ""}, line=${dialogueLineCN || ""}, delivery=${dialogueDeliveryCN || ""}

Validation Issues to Fix:
${issuesText}
`;

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: AUTOFIX_PROMPT },
          { role: "user", content: currentOutput },
        ],
        temperature: 0,
        max_tokens: 4096,
        stream: false,
      }),
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return Response.json({ error: `LLM 返回 ${res.status}: ${errText.slice(0, 200)}` }, { status: 502 });
    }

    const data = await res.json();
    const rawContent = data.choices?.[0]?.message?.content || "";

    const fixes = safeJsonParse(rawContent);

    return Response.json({ fixes });
  } catch (error) {
    const errMsg = (error as Error).message;
    console.error("AutoFix API error:", errMsg);
    return Response.json({ error: `修复失败: ${errMsg}` }, { status: 500 });
  }
}
