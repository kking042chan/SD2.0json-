import { NextRequest } from "next/server";

// ====== 4 路独立 Prompt（双语：英文 + 中文）======

const SCENE_PROMPT = `You are a film cinematography translator. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

RULES:
1. Keep proper names as-is, NEVER use pronouns (he/she/they). 张三→"Zhang San".
2. Describe ONLY what is VISIBLE in the frame: setting, character appearance, lighting, physical actions. Do NOT describe style, mood, atmosphere, or visual aesthetics — those belong to a separate style field.
3. Always use character NAMES, not pronouns.
4. Keep English under 250 words.
5. Provide a natural Chinese translation that preserves all cinematic details.

OUTPUT ONLY:
<partial>
  <main_prompt>English scene description.</main_prompt>
  <main_prompt_cn>中文场景描述，保留所有电影细节。</main_prompt_cn>
</partial>`;

const CAMERA_PROMPT = `You are a cinematography camera director. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

RULES:
1. Use professional camera terms ONLY: push-in, pull-out, pan, tracking shot, follow shot, crane up/down, dolly zoom, close-up, medium shot, wide shot, full shot, overhead shot, low-angle shot, handheld, static shot, oner.
2. Keep proper names as-is, NEVER use pronouns. Always use character NAMES.
3. Describe precise camera movement and physical actions. Keep English under 200 words.
4. If the input describes specific camera moves, faithfully translate them. If not, infer reasonable cinematography. Do NOT repeat scene descriptions or style keywords.
5. Provide a natural Chinese translation.

OUTPUT ONLY:
<partial>
  <motion_guidance>English camera movement description.</motion_guidance>
  <motion_guidance_cn>中文镜头运动描述。</motion_guidance_cn>
</partial>`;

const STYLE_PROMPT = `You are a visual style analyst. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

RULES:
1. Infer 3-4 hyphenated visual style keywords in English from the scene description.
2. Consider lighting mood, color palette, atmosphere, era, and genre.
3. Use cinematic/art-direction vocabulary. Output ONLY keywords, never full sentences or scene descriptions.
4. Provide a Chinese translation of the style description.

OUTPUT ONLY:
<partial>
  <style_token>keyword-one, keyword-two, keyword-three</style_token>
  <style_token_cn>中文风格描述（一句话概括画面风格）</style_token_cn>
</partial>`;

const DIALOGUE_PROMPT = `You are a dialogue extraction specialist. Output ONLY valid XML inside <partial> tags. No thinking, no markdown.

RULES:
1. CRITICAL: Determine the dialogue_type FIRST:
   - "spoken": Character SPEAKING OUT LOUD (lips moving). Markers: 说、喊、问、答、叫、道
   - "internal": Voiceover / inner monologue / narration. Character is THINKING, NOT speaking aloud. No lip movement. Markers: 心想、内心、独白、旁白、默念、暗暗、思忖、OS、画外音、VO
   - "none": No dialogue or narration of any kind in the input.
2. IMPORTANT: BOTH "spoken" AND "internal" types MUST have their character/line/delivery fields filled with the actual content. Only use "null" for text fields when dialogue_type is "none".
3. Extract ALL dialogue-like content from the input. Check ALL quote types: ""「」''""【】, as well as unquoted narration marked by 旁白/内心独白/OS/VO.
4. Identify the speaker/narrator name. For voiceover, use the character name or "旁白".
5. Keep the line in its original language if already in English; otherwise translate to natural English.
6. Describe the emotional delivery in under 15 words.
7. Provide Chinese translations for character name, line, and delivery. For lines already in Chinese, keep them as-is in the CN field.

OUTPUT ONLY:
<partial>
  <dialogue_type>spoken or internal or none</dialogue_type>
  <dialogue_character>Speaker name or "null"</dialogue_character>
  <dialogue_line>Dialogue in English or "null"</dialogue_line>
  <dialogue_delivery>Emotion description or "null"</dialogue_delivery>
  <dialogue_character_cn>角色中文名或"null"</dialogue_character_cn>
  <dialogue_line_cn>中文台词或"null"</dialogue_line_cn>
  <dialogue_delivery_cn>中文情绪描述或"null"</dialogue_delivery_cn>
</partial>`;

const VALIDATION_PROMPT = `You are a quality assurance checker for AI-generated cinematography prompts. You are given the original user input and the generated output. Your job is to verify accuracy and flag issues.

RULES:
1. Check if character names in the input are preserved correctly in the output (not replaced by pronouns).
2. Check if camera movements from the input are translated into correct cinematography terms.
3. Check if dialogue (if present in input) is correctly extracted and translated.
4. Check if the visual style keywords match the scene's mood and setting.
5. Rate each field as: OK / MINOR / MAJOR
6. For each issue, assign the correct field: "main_prompt", "motion_guidance", "style_token", or "dialogue".
7. For each issue, provide a concrete, actionable suggestion for how to fix it (in Chinese).
8. CRITICAL: Do NOT use double quotes inside description or suggestion strings. Use Chinese quotes 「」 or single quotes instead. For example, write「4K高清」not "4K高清".

Output ONLY valid JSON (no markdown, no explanation):
{
  "main_prompt_check": "OK" or "MINOR" or "MAJOR",
  "motion_guidance_check": "OK" or "MINOR" or "MAJOR",
  "style_token_check": "OK" or "MINOR" or "MAJOR",
  "dialogue_check": "OK" or "MINOR" or "MAJOR",
  "overall_rating": "OK" or "MINOR" or "MAJOR",
  "issues": [
    {
      "field": "main_prompt" | "motion_guidance" | "style_token" | "dialogue",
      "severity": "MINOR" | "MAJOR",
      "description": "问题描述（中文）",
      "suggestion": "具体修改建议（中文）"
    }
  ] or []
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

    // 清洗提示词：移除 LLM 无法理解的图片/音频引用标记
    const cleanPrompt = userPrompt
      .replace(/【参考】[\s\S]*?(?=\n\n|\n\[|$)/g, "")  // 移除整个【参考】段
      .replace(/\[禁字幕\]/g, "")
      .replace(/\[禁\s*BGM\]/g, "")
      .replace(/@图片\s*\d+/g, "")        // @图片 1
      .replace(/图片\d+/g, "")             // 图片2
      .replace(/参考图片\d+/g, "")          // 参考图片2
      .replace(/参考音频\d+/g, "")          // 参考音频1
      .replace(/旁白声音参考[^\n]*/g, "")    // 旁白声音参考...
      .replace(/\s{2,}/g, " ")              // 压缩多余空格
      .replace(/ ，/g, "，")                 // 修复标点前多余空格
      .replace(/ 。/g, "。")
      .replace(/\n{3,}/g, "\n\n")         // 压缩多余空行
      .trim();
    // 提取图片引用映射（给视频模型用），从原始提示词中解析
    const assetMapping: Record<string, string> = {};
    const refRegex = /(?:@?图片|参考图片)\s*(\d+)\s*[：:]*\s*([^\n,，;；。]+)/g;
    let refMatch;
    while ((refMatch = refRegex.exec(userPrompt)) !== null) {
      assetMapping[refMatch[1]] = refMatch[2].trim();
    }
    addLog(`收到请求，输入长度: ${userPrompt.length} 字，图片引用: ${Object.keys(assetMapping).length} 个`);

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
    addLog("启动 4 路并行生成（双语）...");

    const [sceneRes, cameraRes, styleRes, dialogueRes] = await Promise.all([
      callLLM(apiKey, baseUrl, model, SCENE_PROMPT, cleanPrompt, 4096).then(
        (r) => ({ ...r, label: "场景描述" })
      ),
      callLLM(apiKey, baseUrl, model, CAMERA_PROMPT, cleanPrompt, 4096).then(
        (r) => ({ ...r, label: "镜头运动" })
      ),
      callLLM(apiKey, baseUrl, model, STYLE_PROMPT, cleanPrompt, 1024).then(
        (r) => ({ ...r, label: "美术风格" })
      ),
      callLLM(apiKey, baseUrl, model, DIALOGUE_PROMPT, cleanPrompt, 2048).then(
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

    // 解析各字段（英文 + 中文）
    const mainPrompt = parseXMLTag(sceneRes.content, "main_prompt");
    const mainPromptCN = parseXMLTag(sceneRes.content, "main_prompt_cn");

    const motionGuidance = parseXMLTag(cameraRes.content, "motion_guidance");
    const motionGuidanceCN = parseXMLTag(cameraRes.content, "motion_guidance_cn");

    const styleToken = parseXMLTag(styleRes.content, "style_token");
    const styleTokenCN = parseXMLTag(styleRes.content, "style_token_cn");

    const dialogueCharacter = parseXMLTag(dialogueRes.content, "dialogue_character");
    const dialogueType = parseXMLTag(dialogueRes.content, "dialogue_type") || "none";
    const dialogueLine = parseXMLTag(dialogueRes.content, "dialogue_line");
    const dialogueDelivery = parseXMLTag(dialogueRes.content, "dialogue_delivery");
    const dialogueCharacterCN = parseXMLTag(dialogueRes.content, "dialogue_character_cn");
    const dialogueLineCN = parseXMLTag(dialogueRes.content, "dialogue_line_cn");
    const dialogueDeliveryCN = parseXMLTag(dialogueRes.content, "dialogue_delivery_cn");

    addLog(
      `解析: 场景${mainPrompt ? "✓" : "✗"} 镜头${motionGuidance ? "✓" : "✗"} 风格${styleToken ? "✓" : "✗"} 台词${dialogueCharacter && dialogueCharacter !== "null" ? "✓" : "-"}`
    );
    addLog(
      `中文: 场景${mainPromptCN ? "✓" : "✗"} 镜头${motionGuidanceCN ? "✓" : "✗"} 风格${styleTokenCN ? "✓" : "✗"} 台词${dialogueCharacterCN && dialogueCharacterCN !== "null" ? "✓" : "-"}`
    );

    // ====== 确定性规则检查（每次结果一致，不依赖 LLM）======
    const deterministicIssues: { field: string; severity: string; description: string; suggestion: string }[] = [];

    // 检查1：代词检测已移除 — LLM 校验会覆盖此检查，且英文场景中代词是正常语法

    // 检查2：空字段检测
    if (!mainPrompt || mainPrompt.length < 20) {
      deterministicIssues.push({
        field: "main_prompt",
        severity: "MINOR",
        description: "场景描述过短或为空，可能解析失败。",
        suggestion: "请重新生成，或手动补充场景描述内容",
      });
    }
    if (!motionGuidance || motionGuidance.length < 10) {
      deterministicIssues.push({
        field: "motion_guidance",
        severity: "MINOR",
        description: "镜头运动描述过短，可能缺少运动细节。",
        suggestion: "建议补充镜头运动方向、速度、景别等专业术语",
      });
    }

    // 检查3：风格关键词是否包含完整句子
    if (styleToken && styleToken.split(/\s+/).length > 8) {
      deterministicIssues.push({
        field: "style_token",
        severity: "MINOR",
        description: "美术风格过长，可能包含完整句子而非关键词。",
        suggestion: "建议精简为 3-4 个连字符风格关键词，如 warm-lighting, film-noir",
      });
    }

    // 检查4：中文名检测已移除 — 正则无法可靠区分人名与普通词汇

    addLog(`确定性检查: 发现 ${deterministicIssues.length} 个问题`);

    // ====== 自动校验 ======
    let validation: {
      main_prompt_check: string;
      motion_guidance_check: string;
      style_token_check: string;
      dialogue_check: string;
      overall_rating: string;
      issues: {
        field: string;
        severity: string;
        description: string;
        suggestion: string;
      }[];
    } | null = null;

    addLog("启动自动校验...");
    let valText = "";
    try {
      const combinedOutput = `
User Input: ${cleanPrompt}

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
        4096
      );
      valText = validationRes.content.trim();
      // 修复中文引号：LLM 返回的 JSON 中可能包含如 "4K高清" 的未转义引号
      // 将 CJK字符"非引号字符 模式中的 " 替换为「
      let cleanVal = valText
        // 去掉 markdown 代码块包裹
        .replace(/^```(?:json)?\s*\n?/i, "")
        .replace(/\n?```\s*$/i, "")
        // 去掉首尾空白和非法前缀
        .replace(/^[^{[]*/, "")
        .replace(/[^}\]]*$/, "")
        .trim();
      // 修复 JSON 字符串值中未转义的中文双引号：中文"中文 → 中文「中文
      cleanVal = cleanVal.replace(/([\u4e00-\u9fff])"([\u4e00-\u9fffa-zA-Z0-9])/g, '$1「$2');

      const parsed = JSON.parse(cleanVal) as {
        main_prompt_check: string;
        motion_guidance_check: string;
        style_token_check: string;
        dialogue_check: string;
        overall_rating: string;
        issues: { field: string; severity: string; description: string; suggestion: string }[];
      };
      validation = parsed;

      // 合并确定性检查结果
      if (deterministicIssues.length > 0) {
        const existingIssues = parsed.issues || [];
        // 去重：按 field + description 去重，确定性结果优先
        const existingKeys = new Set(existingIssues.map((i) => `${i.field}::${i.description}`));
        const newIssues = deterministicIssues.filter(
          (i) => !existingKeys.has(`${i.field}::${i.description}`)
        );
        validation = {
          ...parsed,
          issues: [...existingIssues, ...newIssues],
        };
      }
      addLog(
        `校验完成: 整体评级 ${parsed.overall_rating}, 问题数 ${
          parsed.issues?.length || 0
        }, 耗时 ${validationRes.duration}ms`
      );
    } catch (valErr) {
      addLog(`校验失败 | 错误: ${(valErr as Error).message} | 原始响应: ${valText.slice(0, 300)}`);
      // 尝试降级解析：如果 JSON.parse 失败，试试提取纯文本 issues
      let fallbackIssues: { field: string; severity: string; description: string; suggestion: string }[] = [];
      try {
        // 尝试匹配旧格式：字符串数组
        const oldMatch = valText.match(/"issues"\s*:\s*\[([\s\S]*?)\]/);
        if (oldMatch) {
          const raw = oldMatch[1];
          const strMatches = raw.match(/"([^"]*)"/g);
          if (strMatches) {
            fallbackIssues = strMatches.map((s) => ({
              field: "main_prompt",
              severity: "MINOR",
              description: s.replace(/"/g, ""),
              suggestion: "请手动检查此项",
            }));
          }
        }
      } catch {
        // 降级也失败，忽略
      }
      validation = {
        main_prompt_check: "UNKNOWN",
        motion_guidance_check: "UNKNOWN",
        style_token_check: "UNKNOWN",
        dialogue_check: "UNKNOWN",
        overall_rating: "UNKNOWN",
        issues: fallbackIssues.length > 0 ? fallbackIssues : [{ field: "main_prompt", severity: "MAJOR", description: "校验步骤失败，请手动检查", suggestion: "建议重新生成或手动编辑输出内容" }],
      };

      // 即使 LLM 校验失败，也合并确定性检查结果
      if (deterministicIssues.length > 0) {
        validation = {
          ...validation,
          issues: [...validation.issues, ...deterministicIssues],
        };
      }
    }

    // 返回完整结果（含中英双语）
    return Response.json({
      mainPrompt,
      mainPromptCN,
      motionGuidance,
      motionGuidanceCN,
      styleToken,
      styleTokenCN,
      dialogueCharacter,
      dialogueType,
      dialogueLine,
      dialogueDelivery,
      dialogueCharacterCN,
      dialogueLineCN,
      dialogueDeliveryCN,
      assetMapping,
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
