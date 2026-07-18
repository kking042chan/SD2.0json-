import { NextRequest } from "next/server";

// ====== 4 路独立 Prompt ======

const SCENE_PROMPT = `You are a film cinematography translator. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

RULES:
1. Keep proper names as-is, NEVER use pronouns (he/she/they). 张三→"Zhang San".
2. Describe lighting, setting, character appearance, mood in vivid cinematic detail.
3. Always use character NAMES, not pronouns.
4. Keep under 250 words.

OUTPUT ONLY:
<partial>
  <main_prompt>Scene description with lighting, setting, character appearance, mood.</main_prompt>
</partial>`;

const CAMERA_PROMPT = `You are a cinematography camera director. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

RULES:
1. Use professional camera terms ONLY: push-in, pull-out, pan, tracking shot, follow shot, crane up/down, dolly zoom, close-up, medium shot, wide shot, full shot, overhead shot, low-angle shot, handheld, static shot, oner.
2. Keep proper names as-is, NEVER use pronouns. Always use character NAMES.
3. Describe precise camera movement and physical actions. Keep under 200 words.
4. If the input describes specific camera moves, faithfully translate them. If not, infer reasonable cinematography.

OUTPUT ONLY:
<partial>
  <motion_guidance>Precise camera movement and physical actions.</motion_guidance>
</partial>`;

const STYLE_PROMPT = `You are a visual style analyst. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

RULES:
1. Infer 3-4 hyphenated visual style keywords from the scene description.
2. Consider lighting mood, color palette, atmosphere, era, and genre.
3. Use cinematic/art-direction vocabulary.

OUTPUT ONLY:
<partial>
  <style_token>keyword-one, keyword-two, keyword-three, keyword-four</style_token>
</partial>`;

const DIALOGUE_PROMPT = `You are a dialogue extraction specialist. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

RULES:
1. Extract any spoken lines or dialogue from the input. Check ALL quote types: ""「」''""【】.
2. Identify the speaker's name if mentioned near the dialogue.
3. Translate the spoken line into natural English.
4. Describe the emotional delivery (under 15 words).
5. If there is genuinely NO dialogue, output "null" for all three fields.

OUTPUT ONLY:
<partial>
  <dialogue_character>Speaker name or "null"</dialogue_character>
  <dialogue_line>Dialogue text in English or "null"</dialogue_line>
  <dialogue_delivery>Emotion description or "null"</dialogue_delivery>
</partial>`;

const VALIDATION_PROMPT = `You are a quality assurance checker for AI-generated cinematography prompts. You are given the original user input and the generated output. Your job is to verify accuracy and flag issues.

RULES:
1. Check if character names in the input are preserved correctly in the output (not replaced by pronouns).
2. Check if camera movements from the input are translated into correct cinematography terms.
3. Check if dialogue (if present in input) is correctly extracted and translated.
4. Check if the visual style keywords match the scene's mood and setting.
5. Rate each field as: OK / MINOR / MAJOR

Output ONLY valid JSON (no markdown, no explanation):
{
  "main_prompt_check": "OK" or "MINOR" or "MAJOR",
  "motion_guidance_check": "OK" or "MINOR" or "MAJOR",
  "style_token_check": "OK" or "MINOR" or "MAJOR",
  "dialogue_check": "OK" or "MINOR" or "MAJOR",
  "overall_rating": "OK" or "MINOR" or "MAJOR",
  "issues": ["issue description 1", "issue description 2"] or []
}`;

// ====== 工具函数 ======

function parseXMLTag(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}>(.*?)</${tag}>`, "s"));
  return match ? match[1].trim() : "";
}

async function callLLM(
  apiKey: string,
  baseUrl: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  retries = 1
): Promise<{ content: string; duration: number }> {
  const startTime = Date.now();
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0,
          max_tokens: maxTokens,
          stream: false,
        }),
        signal: AbortSignal.timeout(60000),
      });

      if (!res.ok) {
        throw new Error(`LLM returned ${res.status}`);
      }

      const data = await res.json();
      return {
        content: data.choices?.[0]?.message?.content || "",
        duration: Date.now() - startTime,
      };
    } catch (err) {
      lastError = err as Error;
      if (attempt < retries) {
        // 重试前等待 2 秒
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  }

  throw lastError || new Error("All retries exhausted");
}

// ====== 主路由 ======

export async function POST(request: NextRequest) {
  const logs: string[] = [];
  const addLog = (msg: string) => {
    console.log(`[SEEDANCE] ${msg}`);
    logs.push(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);
  };

  try {
    const { prompt, apiKey: clientApiKey } = await request.json();

    if (!prompt || typeof prompt !== "string" || prompt.trim().length === 0) {
      return Response.json(
        { error: "请输入有效的画面描述", logs },
        { status: 400 }
      );
    }

    const userPrompt = prompt.trim();
    addLog(`收到请求，输入长度: ${userPrompt.length} 字`);

    // 优先使用前端传来的 Key，否则用服务端环境变量
    const apiKey = clientApiKey || process.env.LLM_API_KEY;
    const baseUrl = process.env.LLM_BASE_URL || "https://api.openai.com/v1";
    const model = process.env.LLM_MODEL || "gpt-4o";

    if (!apiKey) {
      return Response.json(
        { error: "未配置 API Key，请在右上角输入", logs },
        { status: 400 }
      );
    }

    addLog(`模型: ${model}, 基础URL: ${baseUrl}`);

    // ====== 4 路并行调用 ======
    addLog("启动 4 路并行生成...");

    const [sceneRes, cameraRes, styleRes, dialogueRes] = await Promise.all([
      callLLM(apiKey, baseUrl, model, SCENE_PROMPT, userPrompt, 4096).then(
        (r) => ({ ...r, label: "场景描述" })
      ),
      callLLM(apiKey, baseUrl, model, CAMERA_PROMPT, userPrompt, 4096).then(
        (r) => ({ ...r, label: "镜头运动" })
      ),
      callLLM(apiKey, baseUrl, model, STYLE_PROMPT, userPrompt, 1024).then(
        (r) => ({ ...r, label: "美术风格" })
      ),
      callLLM(apiKey, baseUrl, model, DIALOGUE_PROMPT, userPrompt, 2048).then(
        (r) => ({ ...r, label: "角色台词" })
      ),
    ]);

    const totalDuration =
      sceneRes.duration +
      cameraRes.duration +
      styleRes.duration +
      dialogueRes.duration;

    addLog(
      `4 路完成: 场景 ${sceneRes.duration}ms, 镜头 ${cameraRes.duration}ms, 风格 ${styleRes.duration}ms, 台词 ${dialogueRes.duration}ms`
    );

    // 解析各字段
    const mainPrompt = parseXMLTag(sceneRes.content, "main_prompt");
    const motionGuidance = parseXMLTag(cameraRes.content, "motion_guidance");
    const styleToken = parseXMLTag(styleRes.content, "style_token");
    const dialogueCharacter = parseXMLTag(
      dialogueRes.content,
      "dialogue_character"
    );
    const dialogueLine = parseXMLTag(dialogueRes.content, "dialogue_line");
    const dialogueDelivery = parseXMLTag(
      dialogueRes.content,
      "dialogue_delivery"
    );

    addLog(
      `解析结果: 场景${mainPrompt ? "✓" : "✗"} 镜头${
        motionGuidance ? "✓" : "✗"
      } 风格${styleToken ? "✓" : "✗"} 台词${
        dialogueCharacter && dialogueCharacter !== "null" ? "✓" : "-"
      }`
    );

    // ====== 自动校验 ======
    let validation: {
      main_prompt_check: string;
      motion_guidance_check: string;
      style_token_check: string;
      dialogue_check: string;
      overall_rating: string;
      issues: string[];
    } | null = null;

    addLog("启动自动校验...");
    try {
      const combinedOutput = `
User Input: ${userPrompt}

Generated Output:
- main_prompt: ${mainPrompt}
- motion_guidance: ${motionGuidance}
- style_token: ${styleToken}
- dialogue: ${dialogueCharacter} | ${dialogueLine} | ${dialogueDelivery}
`;

      const validationRes = await callLLM(
        apiKey,
        baseUrl,
        model,
        VALIDATION_PROMPT,
        combinedOutput,
        2048
      );
      const valText = validationRes.content.trim();
      // 清理可能的 markdown 包裹
      const cleanVal = valText
        .replace(/^```(?:json)?\s*\n?/i, "")
        .replace(/\n?```\s*$/i, "")
        .trim();

      const parsed = JSON.parse(cleanVal) as {
        main_prompt_check: string;
        motion_guidance_check: string;
        style_token_check: string;
        dialogue_check: string;
        overall_rating: string;
        issues: string[];
      };
      validation = parsed;
      addLog(
        `校验完成: 整体评级 ${parsed.overall_rating}, 问题数 ${
          parsed.issues?.length || 0
        }, 耗时 ${validationRes.duration}ms`
      );
    } catch (valErr) {
      addLog(`校验失败: ${(valErr as Error).message}`);
      validation = {
        main_prompt_check: "UNKNOWN",
        motion_guidance_check: "UNKNOWN",
        style_token_check: "UNKNOWN",
        dialogue_check: "UNKNOWN",
        overall_rating: "UNKNOWN",
        issues: ["Validation step failed"],
      };
    }

    // 返回完整结果
    return Response.json({
      mainPrompt,
      motionGuidance,
      styleToken,
      dialogueCharacter,
      dialogueLine,
      dialogueDelivery,
      validation,
      logs,
      timing: {
        totalDuration,
        sceneMs: sceneRes.duration,
        cameraMs: cameraRes.duration,
        styleMs: styleRes.duration,
        dialogueMs: dialogueRes.duration,
      },
    });
  } catch (error) {
    const errMsg = (error as Error).message;
    console.error("Generate API error:", errMsg);
    addLog(`错误: ${errMsg}`);
    return Response.json(
      { error: `生成失败: ${errMsg}`, logs },
      { status: 500 }
    );
  }
}
