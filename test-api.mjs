// 测试脚本：直接调用 LLM API，查看原始返回
// 用法: node test-api.mjs

const API_KEY = process.env.LLM_API_KEY || "sk-CLMhHGl9NrT28ZjlSRSTBVFM3PO7OfjZ3mnOGYo3904iO2Oe";
const BASE_URL = process.env.LLM_BASE_URL || "https://ai.t8star.org/v1";
const MODEL = process.env.LLM_MODEL || "claude-sonnet-4-20250514";

// 模拟一段中文剧本输入（包含台词）
const TEST_INPUT = `狭窄的楼梯间里，只有一扇小窗透进昏暗的光。Nico瘫坐在墙角，浑身是血，大口喘着气。他看到了Camilla Moore冲进来，Nico用尽全力嘶吼："滚开！"`;

const SYSTEM_PROMPT = `You are a professional film cinematography translator. Output ONLY valid XML inside <output> tags. Do NOT output any thinking, reasoning, markdown fences, or explanations.

=== ABSOLUTE RULES (violating any of these is a critical failure) ===

1. CHARACTER NAMES: NEVER replace proper names with pronouns.
2. CAMERA TERMINOLOGY: Use professional cinematography vocabulary ONLY.
3. DESCRIBE ACTIONS, NOT PRONOUNS.
4. DIALOGUE EXTRACTION (CRITICAL): Extract dialogue if present.
5. OUTPUT FORMAT: Strictly this XML and nothing else:
<output>
  <main_prompt>Detailed scene description with lighting, setting, character appearance, and mood. Use character NAMES, not pronouns.</main_prompt>
  <motion_guidance>Precise camera movement and character physical actions using cinematography terms. Use character NAMES, not pronouns.</motion_guidance>
  <style_token>3-4 hyphenated style keywords in English</style_token>
  <dialogue_character>Character name, or "null" if no dialogue</dialogue_character>
  <dialogue_line>Dialogue text in English, or "null" if no dialogue</dialogue_line>
  <dialogue_delivery>Emotion or tone of delivery, or "null" if no dialogue</dialogue_delivery>
</output>`;

async function main() {
  console.log("=== 测试 LLM API 调用 ===\n");
  console.log("输入内容:");
  console.log(TEST_INPUT);
  console.log("\n--- 调用 API ---\n");

  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: TEST_INPUT },
        ],
        temperature: 0,
        max_tokens: 8192,
        stream: false, // 非流式，方便查看完整结果
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error("API 错误:", res.status, errText);
      return;
    }

    const data = await res.json();
    const content = data.choices?.[0]?.message?.content || "";

    console.log("=== LLM 原始返回 ===");
    console.log(content);
    console.log("\n=== 解析结果 ===");

    // 提取各字段
    const extract = (tag) => {
      const m = content.match(new RegExp(`<${tag}>(.*?)</${tag}>`, "s"));
      return m ? m[1].trim() : "【未提取到】";
    };

    console.log("场景描述:", extract("main_prompt"));
    console.log("镜头运动:", extract("motion_guidance"));
    console.log("美术风格:", extract("style_token"));
    console.log("角色名:", extract("dialogue_character"));
    console.log("台词:", extract("dialogue_line"));
    console.log("情绪:", extract("dialogue_delivery"));

    // 检查是否有 reasoning
    const reasoning = data.choices?.[0]?.message?.reasoning_content;
    if (reasoning) {
      console.log("\n=== 模型思考过程 ===");
      console.log(reasoning.substring(0, 500));
    }
  } catch (err) {
    console.error("请求失败:", err);
  }
}

main();
