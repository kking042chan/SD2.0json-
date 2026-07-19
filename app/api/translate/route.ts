import { NextRequest } from "next/server";

const TRANSLATE_PROMPT = `You are a professional translator. Translate the following Chinese text to English. Preserve all cinematic details, proper names, and technical terms. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

OUTPUT ONLY:
<partial>
  <scene>English scene description</scene>
  <camera>English camera movement</camera>
  <style>English style keywords</style>
  <dialogue_character>English character name</dialogue_character>
  <dialogue_line>English dialogue line</dialogue_line>
  <dialogue_delivery>English delivery description</dialogue_delivery>
</partial>`;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      sceneCN,
      cameraCN,
      artStyleCN,
      dialogueCharacterCN,
      dialogueLineCN,
      dialogueDeliveryCN,
      apiKey: clientApiKey,
    } = body;

    const apiKey = clientApiKey || process.env.LLM_API_KEY;
    const baseUrl = process.env.LLM_BASE_URL || "https://api.openai.com/v1";
    const model = process.env.LLM_MODEL || "gpt-4o";

    if (!apiKey) {
      return Response.json({ error: "未配置 API Key" }, { status: 400 });
    }

    const userContent = `
Scene: ${sceneCN || "(empty)"}
Camera: ${cameraCN || "(empty)"}
Style: ${artStyleCN || "(empty)"}
Dialogue Character: ${dialogueCharacterCN || "(empty)"}
Dialogue Line: ${dialogueLineCN || "(empty)"}
Dialogue Delivery: ${dialogueDeliveryCN || "(empty)"}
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
          { role: "system", content: TRANSLATE_PROMPT },
          { role: "user", content: userContent },
        ],
        temperature: 0,
        max_tokens: 2048,
        stream: false,
      }),
      signal: AbortSignal.timeout(30000),
    });

    if (!res.ok) {
      return Response.json({ error: `翻译失败: HTTP ${res.status}` }, { status: 500 });
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || "";

    const parse = (tag: string) => {
      const match = content.match(new RegExp(`<${tag}>(.*?)</${tag}>`, "s"));
      return match ? match[1].trim() : "";
    };

    return Response.json({
      scene: parse("scene"),
      camera: parse("camera"),
      artStyle: parse("style"),
      dialogueCharacter: parse("dialogue_character"),
      dialogueLine: parse("dialogue_line"),
      dialogueDelivery: parse("dialogue_delivery"),
    });
  } catch (error) {
    return Response.json({ error: `翻译异常: ${(error as Error).message}` }, { status: 500 });
  }
}
