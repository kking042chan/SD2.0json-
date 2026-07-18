import { NextRequest } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const { apiKey } = await request.json();

    if (!apiKey || typeof apiKey !== "string") {
      return Response.json({ success: false, error: "请提供 API Key" }, { status: 400 });
    }

    const baseUrl = process.env.LLM_BASE_URL || "https://api.openai.com/v1";
    const model = process.env.LLM_MODEL || "gpt-4o";

    // 发送一个最小请求测试连接
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 1,
        stream: false,
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      const errText = await res.text();
      return Response.json({
        success: false,
        error: `连接失败: HTTP ${res.status}`,
        detail: errText.slice(0, 200),
      });
    }

    return Response.json({
      success: true,
      model,
      baseUrl,
    });
  } catch (error) {
    return Response.json({
      success: false,
      error: `连接异常: ${(error as Error).message}`,
    });
  }
}
