"use client";

import { useState, useMemo, useRef, useCallback, useEffect } from "react";

// ========================
// 类型定义
// ========================

interface GenerateResult {
  mainPrompt: string;
  mainPromptCN: string;
  motionGuidance: string;
  motionGuidanceCN: string;
  styleToken: string;
  styleTokenCN: string;
  dialogueCharacter: string;
  dialogueType: string;
  assetMapping: Record<string, string>;
  dialogueLine: string;
  dialogueDelivery: string;
  dialogueCharacterCN: string;
  dialogueLineCN: string;
  dialogueDeliveryCN: string;
  validation: {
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
  } | null;
  logs: string[];
  timing: {
    totalDuration: number;
    sceneMs: number;
    cameraMs: number;
    styleMs: number;
    dialogueMs: number;
  };
}

interface HistoryEntry {
  id: string;
  timestamp: number;
  input: string;
  result: GenerateResult;
}

const MAX_HISTORY = 10;

// ========================
// 工具函数
// ========================

function normalizeNull(val: string): string {
  return val === "null" ? "" : val;
}

function buildSeedanceJSON(
  mainPrompt: string,
  motionGuidance: string,
  styleToken: string,
  dialogueType: string,
  assetMapping: Record<string, string>,
  dialogueCharacter: string,
  dialogueLine: string,
  dialogueDelivery: string
) {
  const cleanCharacter = normalizeNull(dialogueCharacter);
  const cleanLine = normalizeNull(dialogueLine);
  const cleanDelivery = normalizeNull(dialogueDelivery);

  // spoken=唇形同步, internal=旁白不触发唇形, 但都写入JSON供参考
  const hasContent = !!cleanCharacter || !!cleanLine || !!cleanDelivery;

  return {
    pipeline: "seedance2.0",
    system: {
      negative_prompt:
        "anime, cartoon, 3d render, CGI, cel shaded, 2.5D, illustrated, stylized, text, subtitles, captions, words, letters, watermark, speech bubbles, music notes, audio visualizer, blurry, distorted, low quality, jpeg artifacts, fast motion, chaotic movement, shaky cam, cuts, editing transitions",
      global_quality_tags:
        "masterpiece, best quality, 8k, photorealistic, live-action, cinematic, film grain, film look, stable identity",
      seed: 0,
      steps: 100,
      cfg_scale: 7.0,
      fps: 24,
      num_frames: 120,
      motion_scale: 1.0,
    },
    user: {
      main_prompt: mainPrompt,
      motion_guidance: motionGuidance
        ? `One continuous unbroken take. ${motionGuidance}.`
        : "One continuous unbroken take.",
      style_token: styleToken,
      dialogue: hasContent
        ? [
            {
              character: cleanCharacter || "Character",
              line: cleanLine || "",
              delivery: cleanDelivery || "",
              note: dialogueType === "spoken"
                ? "Lip-sync dialogue: for contextual emotion and lip movement reference. NO on-screen text, subtitles, or captions."
                : "VOICEOVER / INTERNAL MONOLOGUE — NO lip movement. Contextual emotion reference only. NO on-screen text.",
            },
          ]
        : [],
      asset_mapping: (assetMapping && Object.keys(assetMapping).length > 0) ? assetMapping : {},
    },
  };
}

// ========================
// 校验标签组件
// ========================

function CheckBadge({ rating }: { rating: string }) {
  const config: Record<string, { bg: string; text: string; label: string }> = {
    OK: { bg: "bg-green-100 dark:bg-green-900/30", text: "text-green-700 dark:text-green-400", label: "✓ 通过" },
    MINOR: { bg: "bg-amber-100 dark:bg-amber-900/30", text: "text-amber-700 dark:text-amber-400", label: "⚠ 小问题" },
    MAJOR: { bg: "bg-red-100 dark:bg-red-900/30", text: "text-red-700 dark:text-red-400", label: "✗ 大问题" },
    UNKNOWN: { bg: "bg-zinc-100 dark:bg-zinc-800", text: "text-zinc-500 dark:text-zinc-400", label: "? 未知" },
  };
  const c = config[rating] || config.UNKNOWN;
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${c.bg} ${c.text}`}>
      {c.label}
    </span>
  );
}

// 按字段筛选校验问题
function getFieldIssues(
  validation: GenerateResult["validation"],
  field: string
) {
  if (!validation?.issues) return [];
  return validation.issues.filter((i) => i.field === field);
}
/** 获取字段校验摘要，用于标签头部的徽章 */
function getFieldIssueSummary(
  validation: GenerateResult["validation"],
  field: string
): { count: number; majorCount: number; label: string; color: string } | null {
  const issues = getFieldIssues(validation, field);
  if (issues.length === 0) return null;
  const majorCount = issues.filter((i) => i.severity === "MAJOR").length;
  const minorCount = issues.length - majorCount;
  const parts: string[] = [];
  if (majorCount > 0) parts.push(`${majorCount}严重`);
  if (minorCount > 0) parts.push(`${minorCount}提醒`);
  return {
    count: issues.length,
    majorCount,
    label: parts.join(" "),
    color: majorCount > 0 ? "red" : "amber",
  };
}


/** 字段级校验问题，默认折叠，点击展开 */
function FieldIssues({ issues, fieldName, onFixIssue }: {
  issues: { severity: string; description: string; suggestion: string }[];
  fieldName: string;
  onFixIssue?: (issue: { severity: string; description: string; suggestion: string }, fieldName: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [fixingIdx, setFixingIdx] = useState<number | null>(null);
  if (!issues || issues.length === 0) return null;
  const majorCount = issues.filter((i) => i.severity === "MAJOR").length;

  const handleCopySuggestion = async (idx: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 2000);
    } catch {
      // ignore
    }
  };

  const handleFixSingle = async (idx: number, issue: { severity: string; description: string; suggestion: string }) => {
    if (!onFixIssue) return;
    setFixingIdx(idx);
    try {
      await onFixIssue(issue, fieldName);
    } finally {
      setFixingIdx(null);
    }
  };

  return (
    <div className="mt-0.5">
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors cursor-pointer"
      >
        <span className="text-[9px]">{expanded ? "▲ 收起详情" : "▼ 展开详情"}</span>
        {majorCount > 0 && (
          <span className="text-red-500 font-medium">({majorCount} 严重)</span>
        )}
      </button>
      {expanded && (
        <div className="mt-1 flex flex-col gap-1">
          {issues.map((issue, i) => (
            <div key={i} className="rounded border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-2 py-1">
              <p className="text-[10px] font-medium text-amber-700 dark:text-amber-400">
                {issue.severity === "MAJOR" ? "⚠" : "⚡"} {issue.description}
              </p>
              <div className="flex items-center justify-between gap-1">
                <p className="text-[10px] text-green-700 dark:text-green-400">💡 {issue.suggestion}</p>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleCopySuggestion(i, issue.suggestion)}
                    className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-amber-200 dark:bg-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-300 dark:hover:bg-amber-700 transition-colors"
                  >
                    {copiedIdx === i ? "已复制" : "复制建议"}
                  </button>
                  {onFixIssue && (
                    <button
                      onClick={() => handleFixSingle(i, issue)}
                      disabled={fixingIdx === i}
                      className="px-1.5 py-0.5 rounded text-[9px] font-medium bg-green-200 dark:bg-green-900/30 text-green-700 dark:text-green-400 hover:bg-green-300 dark:hover:bg-green-800 transition-colors disabled:opacity-50"
                    >
                      {fixingIdx === i ? "修复中..." : "修复此项"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ========================
// 主组件
// ========================

export default function Home() {
  // --- API Key ---
  const [apiKey, setApiKey] = useState("");
  const [apiKeyStatus, setApiKeyStatus] = useState<"idle" | "testing" | "ok" | "fail">("idle");
  const [apiKeyMsg, setApiKeyMsg] = useState("");

  // --- 左侧输入区 ---
  const [inputText, setInputText] = useState("");

  // --- 中间参数微调区（英文，用于 JSON 输出）---
  const [scene, setScene] = useState("");
  const [camera, setCamera] = useState("");
  const [artStyle, setArtStyle] = useState("");
  const [dialogueCharacter, setDialogueCharacter] = useState("");
  const [dialogueType, setDialogueType] = useState("none");
  const [assetMapping, setAssetMapping] = useState<Record<string, string>>({});
  const [dialogueLine, setDialogueLine] = useState("");
  const [dialogueDelivery, setDialogueDelivery] = useState("");

  // --- 中间参数微调区（中文，用于审阅展示）---
  const [sceneCN, setSceneCN] = useState("");
  const [cameraCN, setCameraCN] = useState("");
  const [artStyleCN, setArtStyleCN] = useState("");
  const [dialogueCharacterCN, setDialogueCharacterCN] = useState("");
  const [dialogueLineCN, setDialogueLineCN] = useState("");
  const [dialogueDeliveryCN, setDialogueDeliveryCN] = useState("");

  // --- UI 状态 ---
  const [copied, setCopied] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [isAutoFixing, setIsAutoFixing] = useState(false);
  const [fixApplied, setFixApplied] = useState(false);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  // --- 校验 + 日志 + 耗时 ---
  const [validation, setValidation] = useState<GenerateResult["validation"]>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [timing, setTiming] = useState<GenerateResult["timing"] | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [showValidation, setShowValidation] = useState(true);

  // --- 历史记录 ---
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // 初始化：从 localStorage 加载 API Key 和历史
  useEffect(() => {
    const savedKey = localStorage.getItem("seedance_api_key");
    if (savedKey) {
      setApiKey(savedKey);
    }
    try {
      const savedHistory = localStorage.getItem("seedance_history");
      if (savedHistory) {
        setHistory(JSON.parse(savedHistory));
      }
    } catch (err) {
      // ignore
    }
  }, []);

  // ========================
  // 派生状态
  // ========================

  const jsonOutput = useMemo(
    () =>
      buildSeedanceJSON(
        scene,
        camera,
        artStyle,
        dialogueType,
        assetMapping,
        dialogueCharacter,
        dialogueLine,
        dialogueDelivery
      ),
    [scene, camera, artStyle, dialogueType, dialogueCharacter, dialogueLine, dialogueDelivery, assetMapping]
  );

  const jsonString = useMemo(
    () => JSON.stringify(jsonOutput, null, 2),
    [jsonOutput]
  );

  const hasContent = !!(scene || camera || artStyle || dialogueCharacter || dialogueLine || dialogueDelivery);

  // ========================
  // 事件处理
  // ========================

  /** 测试 API Key 连接 */
  const handleTestApiKey = async () => {
    if (!apiKey.trim()) {
      setApiKeyStatus("fail");
      setApiKeyMsg("请输入 API Key");
      return;
    }
    setApiKeyStatus("testing");
    setApiKeyMsg("");
    try {
      const res = await fetch("/api/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: apiKey.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setApiKeyStatus("ok");
        setApiKeyMsg(`连接成功 (模型: ${data.model})`);
        localStorage.setItem("seedance_api_key", apiKey.trim());
      } else {
        setApiKeyStatus("fail");
        setApiKeyMsg(data.error || "连接失败");
      }
    } catch (err) {
      setApiKeyStatus("fail");
      setApiKeyMsg("网络异常，无法连接");
    }
  };

  /** 复制 JSON */
  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(jsonString);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      const pre = document.getElementById("json-output") as HTMLPreElement;
      if (pre) {
        const range = document.createRange();
        range.selectNodeContents(pre);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        setError("已选中 JSON，请使用 Cmd+C 复制");
      }
    }
  }, [jsonString]);

  /** 清空所有表单 */
  const handleClear = useCallback(() => {
    setInputText("");
    setScene("");
    setCamera("");
    setArtStyle("");
    setDialogueCharacter("");
    setDialogueType("none");
    setAssetMapping({});
    setDialogueLine("");
    setDialogueDelivery("");
    setSceneCN("");
    setCameraCN("");
    setArtStyleCN("");
    setDialogueCharacterCN("");
    setDialogueLineCN("");
    setDialogueDeliveryCN("");
    setValidation(null);
    setLogs([]);
    setTiming(null);
    setError("");
    setCopied(false);
  }, []);

  /** 从历史记录恢复 */
  const handleRestoreHistory = (entry: HistoryEntry) => {
    setInputText(entry.input);
    setScene(entry.result.mainPrompt);
    setCamera(entry.result.motionGuidance);
    setArtStyle(entry.result.styleToken);
    setDialogueCharacter(normalizeNull(entry.result.dialogueCharacter));
    setDialogueType(entry.result.dialogueType || "none");
    setAssetMapping(entry.result.assetMapping || {});
    setDialogueLine(normalizeNull(entry.result.dialogueLine));
    setDialogueDelivery(normalizeNull(entry.result.dialogueDelivery));
    setSceneCN(entry.result.mainPromptCN || "");
    setCameraCN(entry.result.motionGuidanceCN || "");
    setArtStyleCN(entry.result.styleTokenCN || "");
    setDialogueCharacterCN(normalizeNull(entry.result.dialogueCharacterCN || ""));
    setDialogueLineCN(normalizeNull(entry.result.dialogueLineCN || ""));
    setDialogueDeliveryCN(normalizeNull(entry.result.dialogueDeliveryCN || ""));
    setValidation(entry.result.validation);
    setLogs(entry.result.logs);
    setTiming(entry.result.timing);
    setShowHistory(false);
  };

  /** 删除历史记录 */
  const handleDeleteHistory = (id: string) => {
    const updated = history.filter((h) => h.id !== id);
    setHistory(updated);
    localStorage.setItem("seedance_history", JSON.stringify(updated));
  };

  /** 生成 */
  const handleGenerate = async () => {
    if (!inputText.trim()) {
      setError("请先在左侧输入框中描述你脑海中的画面");
      return;
    }

    setIsGenerating(true);
    setError("");
    setValidation(null);
    setLogs([]);
    setTiming(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: inputText.trim(),
          apiKey: apiKey.trim() || undefined,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        let errorMsg = "大模型调用失败，请稍后重试";
        try {
          const data = await res.json();
          errorMsg = data.error || errorMsg;
          if (data.logs) setLogs(data.logs);
        } catch (err) {
          // ignore
        }
        setScene("");
        setCamera("");
        setArtStyle("");
        setDialogueCharacter("");
        setDialogueType("none");
    setAssetMapping({});
        setDialogueLine("");
        setDialogueDelivery("");
        setSceneCN("");
        setCameraCN("");
        setArtStyleCN("");
        setDialogueCharacterCN("");
        setDialogueLineCN("");
        setDialogueDeliveryCN("");
        setError(errorMsg);
        setIsGenerating(false);
        return;
      }

      const data = (await res.json()) as GenerateResult;

      // 回填英文表单
      if (data.mainPrompt) setScene(data.mainPrompt);
      if (data.motionGuidance) setCamera(data.motionGuidance);
      if (data.styleToken) setArtStyle(data.styleToken);
      if (data.dialogueCharacter) setDialogueCharacter(normalizeNull(data.dialogueCharacter));
      if (data.dialogueLine) setDialogueLine(normalizeNull(data.dialogueLine));
      if (data.dialogueDelivery) setDialogueDelivery(normalizeNull(data.dialogueDelivery));
      if (data.dialogueType) setDialogueType(data.dialogueType);
      if (data.assetMapping) setAssetMapping(data.assetMapping);

      // 回填中文表单
      if (data.mainPromptCN) setSceneCN(data.mainPromptCN);
      if (data.motionGuidanceCN) setCameraCN(data.motionGuidanceCN);
      if (data.styleTokenCN) setArtStyleCN(data.styleTokenCN);
      if (data.dialogueCharacterCN) setDialogueCharacterCN(normalizeNull(data.dialogueCharacterCN));
      if (data.dialogueLineCN) setDialogueLineCN(normalizeNull(data.dialogueLineCN));
      if (data.dialogueDeliveryCN) setDialogueDeliveryCN(normalizeNull(data.dialogueDeliveryCN));

      // 校验 + 日志 + 耗时
      setValidation(data.validation);
      setLogs(data.logs);
      setTiming(data.timing);

      // 保存历史
      const newEntry: HistoryEntry = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        timestamp: Date.now(),
        input: inputText.trim(),
        result: data,
      };
      const updated = [newEntry, ...history].slice(0, MAX_HISTORY);
      setHistory(updated);
      try {
        localStorage.setItem("seedance_history", JSON.stringify(updated));
      } catch (err) {
        // storage full, ignore
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setError("网络请求失败，请检查服务器是否正常运行。可点击重试。");
    } finally {
      setIsGenerating(false);
      abortRef.current = null;
    }
  };

  /** 批量同步翻译：中文 → 英文 */
  const handleTranslate = async () => {
    const hasCN = sceneCN || cameraCN || artStyleCN || dialogueCharacterCN || dialogueLineCN || dialogueDeliveryCN;
    if (!hasCN) {
      setError("没有中文内容可翻译，请先生成");
      return;
    }

    setIsTranslating(true);
    setError("");

    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sceneCN,
          cameraCN,
          artStyleCN,
          dialogueCharacterCN,
          dialogueLineCN,
          dialogueDeliveryCN,
          apiKey: apiKey.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "翻译失败");
        return;
      }

      const data = await res.json();

      // 更新英文字段（只更新非空的翻译结果）
      if (data.scene) setScene(data.scene);
      if (data.camera) setCamera(data.camera);
      if (data.artStyle) setArtStyle(data.artStyle);
      if (data.dialogueCharacter) setDialogueCharacter(data.dialogueCharacter);
      if (data.dialogueLine) setDialogueLine(data.dialogueLine);
      if (data.dialogueDelivery) setDialogueDelivery(data.dialogueDelivery);

      setError("");
    } catch (err) {
      setError("翻译网络异常");
    } finally {
      setIsTranslating(false);
    }
  };

  /** 一键修复：将校验问题发送给 LLM，返回修正后的字段 */
  const handleAutoFix = async () => {
    if (!validation?.issues || validation.issues.length === 0) {
      setError("没有需要修复的问题");
      return;
    }

    setIsAutoFixing(true);
    setError("");
    setFixApplied(false);

    try {
      const res = await fetch("/api/autofix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalInput: inputText,
          scene, sceneCN,
          camera, cameraCN,
          artStyle, artStyleCN,
          dialogueType, dialogueCharacter, dialogueLine, dialogueDelivery,
          dialogueCharacterCN, dialogueLineCN, dialogueDeliveryCN,
          issues: validation.issues,
          apiKey: apiKey.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `修复失败 (HTTP ${res.status})`);
        return;
      }

      const { fixes } = await res.json();

      // 只更新有非空修复值的字段
      if (fixes.scene) setScene(fixes.scene);
      if (fixes.sceneCN) setSceneCN(fixes.sceneCN);
      if (fixes.camera) setCamera(fixes.camera);
      if (fixes.cameraCN) setCameraCN(fixes.cameraCN);
      if (fixes.artStyle) setArtStyle(fixes.artStyle);
      if (fixes.artStyleCN) setArtStyleCN(fixes.artStyleCN);
      if (fixes.dialogueType && fixes.dialogueType !== "null") setDialogueType(fixes.dialogueType);
      if (fixes.dialogueCharacter) setDialogueCharacter(normalizeNull(fixes.dialogueCharacter));
      if (fixes.dialogueLine) setDialogueLine(normalizeNull(fixes.dialogueLine));
      if (fixes.dialogueDelivery) setDialogueDelivery(normalizeNull(fixes.dialogueDelivery));
      if (fixes.dialogueCharacterCN) setDialogueCharacterCN(normalizeNull(fixes.dialogueCharacterCN));
      if (fixes.dialogueLineCN) setDialogueLineCN(normalizeNull(fixes.dialogueLineCN));
      if (fixes.dialogueDeliveryCN) setDialogueDeliveryCN(normalizeNull(fixes.dialogueDeliveryCN));

      setFixApplied(true);
      setValidation(null);
      setTimeout(() => setFixApplied(false), 3000);
    } catch (err) {
      setError(`修复网络异常: ${(err as Error).message}`);
    } finally {
      setIsAutoFixing(false);
    }
  };

  /** 单条修复：仅针对一个具体问题调用 LLM 修复 */
  const handleFixSingleIssue = async (
    issue: { severity: string; description: string; suggestion: string },
    fieldName: string
  ) => {
    setError("");

    try {
      const res = await fetch("/api/autofix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalInput: inputText,
          scene, sceneCN,
          camera, cameraCN,
          artStyle, artStyleCN,
          dialogueType, dialogueCharacter, dialogueLine, dialogueDelivery,
          dialogueCharacterCN, dialogueLineCN, dialogueDeliveryCN,
          issues: [{ ...issue, field: fieldName }],
          apiKey: apiKey.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `单条修复失败 (HTTP ${res.status})`);
        return;
      }

      const { fixes } = await res.json();

      // 更新对应字段
      if (fixes.scene) setScene(fixes.scene);
      if (fixes.sceneCN) setSceneCN(fixes.sceneCN);
      if (fixes.camera) setCamera(fixes.camera);
      if (fixes.cameraCN) setCameraCN(fixes.cameraCN);
      if (fixes.artStyle) setArtStyle(fixes.artStyle);
      if (fixes.artStyleCN) setArtStyleCN(fixes.artStyleCN);
      if (fixes.dialogueType && fixes.dialogueType !== "null") setDialogueType(fixes.dialogueType);
      if (fixes.dialogueCharacter) setDialogueCharacter(normalizeNull(fixes.dialogueCharacter));
      if (fixes.dialogueLine) setDialogueLine(normalizeNull(fixes.dialogueLine));
      if (fixes.dialogueDelivery) setDialogueDelivery(normalizeNull(fixes.dialogueDelivery));
      if (fixes.dialogueCharacterCN) setDialogueCharacterCN(normalizeNull(fixes.dialogueCharacterCN));
      if (fixes.dialogueLineCN) setDialogueLineCN(normalizeNull(fixes.dialogueLineCN));
      if (fixes.dialogueDeliveryCN) setDialogueDeliveryCN(normalizeNull(fixes.dialogueDeliveryCN));

      // 从校验列表中移除已修复的问题
      if (validation?.issues) {
        const remaining = validation.issues.filter(
          (i) => !(i.field === fieldName && i.description === issue.description)
        );
        if (remaining.length === 0) {
          setValidation(null);
        } else {
          setValidation({ ...validation, issues: remaining });
        }
      }
    } catch (err) {
      setError(`单条修复异常: ${(err as Error).message}`);
    }
  };

  // ========================
  // 渲染
  // ========================

  return (
    <div className="flex flex-col h-screen bg-zinc-50 dark:bg-zinc-900">
      {/* ====== 顶部导航栏 ====== */}
      <header className="flex items-center justify-between h-14 px-6 bg-white dark:bg-zinc-800 border-b border-zinc-200 dark:border-zinc-700 shrink-0">
        <div className="flex items-center gap-4">
          <h1 className="text-lg font-bold text-zinc-800 dark:text-zinc-100">
            SEEDANCE 剧本生成引擎
          </h1>
        </div>

        <div className="flex items-center gap-3">
          {/* API Key 输入 */}
          <div className="flex items-center gap-1.5">
            <input
              type="password"
              className="w-44 h-8 rounded-md border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 px-2.5 text-xs text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
              placeholder="输入 API Key..."
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                setApiKeyStatus("idle");
                setApiKeyMsg("");
              }}
              onKeyDown={(e) => e.key === "Enter" && handleTestApiKey()}
            />
            <button
              onClick={handleTestApiKey}
              disabled={apiKeyStatus === "testing"}
              className="h-8 px-3 rounded-md text-xs font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 transition-colors shrink-0"
            >
              {apiKeyStatus === "testing" ? "检测中..." : "连接"}
            </button>
          </div>
          {apiKeyStatus !== "idle" && (
            <span
              className={`text-[11px] ${
                apiKeyStatus === "ok"
                  ? "text-green-600 dark:text-green-400"
                  : "text-red-500"
              }`}
            >
              {apiKeyMsg}
            </span>
          )}

          <div className="w-px h-5 bg-zinc-300 dark:bg-zinc-600" />

          {/* 历史记录按钮 */}
          <button
            onClick={() => setShowHistory(!showHistory)}
            className="px-3 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-600 transition-colors relative"
          >
            历史 ({history.length})
          </button>

          <button
            onClick={handleClear}
            className="px-3 py-1 text-xs font-medium rounded-md bg-zinc-100 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-600 transition-colors"
          >
            清空全部
          </button>
        </div>
      </header>

      {/* ====== 历史记录弹窗 ====== */}
      {showHistory && (
        <div className="absolute top-14 right-6 z-50 w-96 max-h-96 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 shadow-xl">
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-zinc-700">
            <span className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">历史记录</span>
            <button
              onClick={() => {
                setHistory([]);
                localStorage.removeItem("seedance_history");
                setShowHistory(false);
              }}
              className="text-xs text-red-500 hover:text-red-600"
            >
              清空全部
            </button>
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-zinc-400 p-4 text-center">暂无记录</p>
          ) : (
            history.map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-2.5 border-b border-zinc-100 dark:border-zinc-700/50 hover:bg-zinc-50 dark:hover:bg-zinc-700/30 cursor-pointer group"
              >
                <div className="flex items-center justify-between">
                  <button
                    onClick={() => handleRestoreHistory(entry)}
                    className="text-xs text-left flex-1 truncate text-zinc-600 dark:text-zinc-400"
                  >
                    <span className="text-zinc-400 mr-1">
                      {new Date(entry.timestamp).toLocaleString("zh-CN")}
                    </span>
                    {entry.input.slice(0, 50)}...
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteHistory(entry.id);
                    }}
                    className="text-xs text-zinc-400 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity ml-2 shrink-0"
                  >
                    删除
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ====== 主体三栏布局 ====== */}
      <main className="flex flex-1 gap-0 overflow-hidden">
        {/* ====== 左侧 - 输入区 ====== */}
        <section className="flex flex-col flex-1 p-4 gap-3 min-w-0">
          <h2 className="text-sm font-semibold text-zinc-500 uppercase tracking-wide">
            输入区
          </h2>
          <textarea
            className="flex-1 w-full resize-none rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 p-4 text-sm text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
            placeholder="请输入你脑海中的画面..."
            value={inputText}
            onChange={(e) => {
              setInputText(e.target.value);
              setError("");
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                handleGenerate();
              }
            }}
          />
          <div className="flex items-center justify-between">
            <p className="text-[10px] text-zinc-400">
              {inputText.length > 4000 ? (
                <span className="text-red-500 font-medium">输入过长！超过 4000 字部分将被自动截断</span>
              ) : inputText.length > 2500 ? (
                <span className="text-amber-500">字数较多，建议精简</span>
              ) : (
                <span>字数：{inputText.length}</span>
              )}
            </p>
          </div>
          {error && <p className="text-xs text-red-500 -mt-1">{error}</p>}
          <div className="flex gap-2">
            <button
              onClick={handleGenerate}
              disabled={isGenerating}
              className="flex-1 py-3 rounded-lg bg-blue-600 text-white font-medium text-sm hover:bg-blue-700 active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {isGenerating ? (
                <span className="flex items-center justify-center gap-2">
                  <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  4路并行生成中...
                </span>
              ) : (
                "一键生成剧本"
              )}
            </button>
            {isGenerating && (
              <button
                onClick={() => abortRef.current?.abort()}
                className="px-4 py-3 rounded-lg bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 text-sm font-medium hover:bg-red-200 dark:hover:bg-red-900/50 transition-colors"
              >
                取消
              </button>
            )}
          </div>
          <p className="text-[10px] text-zinc-400 text-center -mt-1">
            提示：按 Cmd/Ctrl + Enter 快速生成
          </p>
        </section>

        {/* ====== 中间 - 参数微调区（中文审阅 + 英文参考）====== */}
        <section className="flex flex-col flex-1 p-4 gap-3 min-w-0 border-x border-zinc-200 dark:border-zinc-700">
          <h2 className="text-sm font-semibold text-zinc-500 uppercase tracking-wide">
            参数微调区
          </h2>
          {/* 同步翻译按钮 */}
          {hasContent && (
            <button
              onClick={handleTranslate}
              disabled={isTranslating}
              className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-700 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {isTranslating ? (
                <>
                  <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  翻译中...
                </>
              ) : (
                "🔄 同步翻译：中文修改 → 更新 JSON"
              )}
            </button>
          )}
          {/* 一键修复按钮 */}
          {hasContent && validation?.issues && validation.issues.length > 0 && (
            <button
              onClick={handleAutoFix}
              disabled={isAutoFixing}
              className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {isAutoFixing ? (
                <>
                  <svg className="animate-spin h-3.5 w-3.5" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  修复中...
                </>
              ) : fixApplied ? (
                "✅ 修复已应用"
              ) : (
                "🔧 一键修复所有问题"
              )}
            </button>
          )}
          <div className="flex flex-col gap-3 flex-1 overflow-y-auto pr-1">

            {/* 场景描述 */}
            <label className={`flex flex-col gap-1 ${getFieldIssues(validation, "main_prompt").length > 0 ? (getFieldIssues(validation, "main_prompt").some(i => i.severity === "MAJOR") ? "border-l-2 border-l-red-400 pl-2.5" : "border-l-2 border-l-amber-400 pl-2.5") : ""}`}>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">场景描述</span>
                {validation && <CheckBadge rating={validation.main_prompt_check} />}
              {getFieldIssueSummary(validation, "main_prompt") && (() => {
                const s = getFieldIssueSummary(validation, "main_prompt")!;
                return (
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${s.color === "red" ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400" : "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400"}`}>
                    {s.label}
                  </span>
                );
              })()}
              </div>
              <textarea
                className="w-full h-20 resize-none rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 p-3 text-sm text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                placeholder="AI 生成后自动填入中文，可手动编辑..."
                value={sceneCN}
                onChange={(e) => setSceneCN(e.target.value)}
              />
              {/* 该字段的校验问题 */}
              <FieldIssues issues={getFieldIssues(validation, "main_prompt")} fieldName="main_prompt" onFixIssue={handleFixSingleIssue} />
              {scene && (
                <div className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-zinc-400">英文（直接编辑可影响 JSON 输出）</span>
                  <textarea
                    className="w-full h-16 resize-none rounded border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800/50 p-2 text-[11px] text-zinc-600 dark:text-zinc-400 placeholder-zinc-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    value={scene}
                    onChange={(e) => setScene(e.target.value)}
                  />
                </div>
              )}
            </label>

            {/* 镜头与运动 */}
            <label className={`flex flex-col gap-1 ${getFieldIssues(validation, "motion_guidance").length > 0 ? (getFieldIssues(validation, "motion_guidance").some(i => i.severity === "MAJOR") ? "border-l-2 border-l-red-400 pl-2.5" : "border-l-2 border-l-amber-400 pl-2.5") : ""}`}>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">镜头与运动</span>
                {validation && <CheckBadge rating={validation.motion_guidance_check} />}
              {getFieldIssueSummary(validation, "motion_guidance") && (() => {
                const s = getFieldIssueSummary(validation, "motion_guidance")!;
                return (
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${s.color === "red" ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400" : "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400"}`}>
                    {s.label}
                  </span>
                );
              })()}
              </div>
              <textarea
                className="w-full h-20 resize-none rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 p-3 text-sm text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                placeholder="AI 生成后自动填入中文，可手动编辑..."
                value={cameraCN}
                onChange={(e) => setCameraCN(e.target.value)}
              />
              {/* 该字段的校验问题 */}
              <FieldIssues issues={getFieldIssues(validation, "motion_guidance")} fieldName="motion_guidance" onFixIssue={handleFixSingleIssue} />
              {camera && (
                <div className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-zinc-400">英文（直接编辑可影响 JSON 输出）</span>
                  <textarea
                    className="w-full h-16 resize-none rounded border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800/50 p-2 text-[11px] text-zinc-600 dark:text-zinc-400 placeholder-zinc-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    value={camera}
                    onChange={(e) => setCamera(e.target.value)}
                  />
                </div>
              )}
            </label>

            {/* 美术风格 */}
            <label className={`flex flex-col gap-1 ${getFieldIssues(validation, "style_token").length > 0 ? (getFieldIssues(validation, "style_token").some(i => i.severity === "MAJOR") ? "border-l-2 border-l-red-400 pl-2.5" : "border-l-2 border-l-amber-400 pl-2.5") : ""}`}>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">美术风格</span>
                {validation && <CheckBadge rating={validation.style_token_check} />}
              {getFieldIssueSummary(validation, "style_token") && (() => {
                const s = getFieldIssueSummary(validation, "style_token")!;
                return (
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${s.color === "red" ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400" : "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400"}`}>
                    {s.label}
                  </span>
                );
              })()}
              </div>
              <input
                type="text"
                className="w-full rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 p-3 text-sm text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                placeholder="AI 生成后自动填入中文，可手动编辑..."
                value={artStyleCN}
                onChange={(e) => setArtStyleCN(e.target.value)}
              />
              {/* 该字段的校验问题 */}
              <FieldIssues issues={getFieldIssues(validation, "style_token")} fieldName="style_token" onFixIssue={handleFixSingleIssue} />
              {artStyle && (
                <div className="flex flex-col gap-0.5">
                  <span className="text-[10px] text-zinc-400">英文（直接编辑可影响 JSON 输出）</span>
                  <input
                    type="text"
                    className="w-full rounded border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800/50 p-2 text-[11px] text-zinc-600 dark:text-zinc-400 placeholder-zinc-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    value={artStyle}
                    onChange={(e) => setArtStyle(e.target.value)}
                  />
                </div>
              )}
            </label>

            {/* 角色台词 */}
            <fieldset className={`flex flex-col gap-2 rounded-lg border border-zinc-200 dark:border-zinc-700 p-3 ${getFieldIssues(validation, "dialogue").length > 0 ? (getFieldIssues(validation, "dialogue").some(i => i.severity === "MAJOR") ? "border-l-2 border-l-red-400" : "border-l-2 border-l-amber-400") : ""}`}>
              <legend className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500 dark:text-zinc-400 px-1">
                角色台词
                {validation && <CheckBadge rating={validation.dialogue_check} />}
                {dialogueType === "internal" && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400">🎙 旁白</span>
                )}
                {dialogueType === "spoken" && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400">💬 对话</span>
                )}
              {getFieldIssueSummary(validation, "dialogue") && (() => {
                const s = getFieldIssueSummary(validation, "dialogue")!;
                return (
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${s.color === "red" ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400" : "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400"}`}>
                    {s.label}
                  </span>
                );
              })()}
              </legend>

              {/* 台词字段的校验问题 */}
              <FieldIssues issues={getFieldIssues(validation, "dialogue")} fieldName="dialogue" onFixIssue={handleFixSingleIssue} />
              <label className="flex flex-col gap-0.5">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-500">角色名</span>
                <input
                  type="text"
                  className="w-full rounded-md border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 px-2.5 py-1.5 text-sm text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                  placeholder="如：主角、旁白..."
                  value={dialogueCharacterCN}
                  onChange={(e) => setDialogueCharacterCN(e.target.value)}
                />
                {dialogueCharacter && dialogueCharacter !== "null" && (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-zinc-400">英文</span>
                    <input
                      type="text"
                      className="w-full rounded border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800/50 px-2 py-1 text-[11px] text-zinc-600 dark:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      value={dialogueCharacter}
                      onChange={(e) => setDialogueCharacter(e.target.value)}
                    />
                  </div>
                )}
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-500">台词内容</span>
                <textarea
                  className="w-full h-16 resize-none rounded-md border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 px-2.5 py-1.5 text-sm text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                  placeholder="输入角色台词..."
                  value={dialogueLineCN}
                  onChange={(e) => setDialogueLineCN(e.target.value)}
                />
                {dialogueLine && dialogueLine !== "null" && (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-zinc-400">英文</span>
                    <textarea
                      className="w-full h-12 resize-none rounded border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800/50 px-2 py-1 text-[11px] text-zinc-600 dark:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      value={dialogueLine}
                      onChange={(e) => setDialogueLine(e.target.value)}
                    />
                  </div>
                )}
              </label>

              <label className="flex flex-col gap-0.5">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-500">说话情绪</span>
                <input
                  type="text"
                  className="w-full rounded-md border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-800 px-2.5 py-1.5 text-sm text-zinc-800 dark:text-zinc-200 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
                  placeholder="如：悲伤、愤怒、平静..."
                  value={dialogueDeliveryCN}
                  onChange={(e) => setDialogueDeliveryCN(e.target.value)}
                />
                {dialogueDelivery && dialogueDelivery !== "null" && (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] text-zinc-400">英文</span>
                    <input
                      type="text"
                      className="w-full rounded border border-zinc-300 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-800/50 px-2 py-1 text-[11px] text-zinc-600 dark:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      value={dialogueDelivery}
                      onChange={(e) => setDialogueDelivery(e.target.value)}
                    />
                  </div>
                )}
              </label>
            </fieldset>
          </div>
        </section>

        {/* ====== 右侧 - 代码展示区 + 校验 + 日志 ====== */}
        <section className="flex flex-col flex-1 p-4 gap-3 min-w-0">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-500 uppercase tracking-wide">
              代码展示区
            </h2>
            <div className="flex items-center gap-2">
              {validation && (
                <CheckBadge rating={validation.overall_rating} />
              )}
              {timing && (
                <span className="text-[10px] text-zinc-400">
                  总耗时 {timing.totalDuration}ms
                </span>
              )}
              {logs.length > 0 && (
                <button
                  onClick={() => setShowLogs(!showLogs)}
                  className="px-2 py-0.5 text-[10px] rounded bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-300 dark:hover:bg-zinc-600 transition-colors"
                >
                  {showLogs ? "隐藏日志" : `日志 (${logs.length})`}
                </button>
              )}
              <button
                onClick={handleCopy}
                disabled={!hasContent}
                className="px-3 py-1 text-xs font-medium rounded-md bg-zinc-700 text-zinc-200 hover:bg-zinc-600 active:scale-95 transition-all disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100"
              >
                {copied ? "已复制 ✓" : "复制 JSON"}
              </button>
            </div>
          </div>

          {/* 校验问题 */}
          {validation && validation.issues && validation.issues.length > 0 && (
            <div className="shrink-0">
              {/* 折叠摘要栏 */}
              <button
                onClick={() => setShowValidation(!showValidation)}
                className="w-full flex items-center justify-between rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1.5 hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors"
              >
                <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  校验发现 {validation.issues.length} 个问题
                </span>
                <span className="text-[10px] text-amber-500">{showValidation ? "▲ 收起" : "▼ 展开"}</span>
              </button>
              {/* 展开的问题列表 */}
              {showValidation && (
                <div className="max-h-28 overflow-auto mt-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 p-1.5">
                  <div className="flex flex-col gap-1.5">
                    {validation.issues.map((issue, i) => {
                      const fieldLabels: Record<string, string> = {
                        main_prompt: "场景",
                        motion_guidance: "镜头",
                        style_token: "风格",
                        dialogue: "台词",
                      };
                      return (
                        <div key={i} className="rounded border border-amber-200 dark:border-amber-800 bg-white dark:bg-zinc-800/50 px-1.5 py-1">
                          <div className="flex items-center gap-1.5">
                            <span className={`text-[10px] font-medium px-1 py-0.5 rounded ${issue.severity === "MAJOR" ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400" : "bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400"}`}>
                              {issue.severity === "MAJOR" ? "大问题" : "小问题"}
                            </span>
                            <span className="text-[10px] text-zinc-400">{fieldLabels[issue.field] || issue.field}</span>
                          </div>
                          <p className="text-[10px] text-amber-700 dark:text-amber-400">{issue.description} <span className="text-green-700 dark:text-green-400">→ {issue.suggestion}</span></p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 调试日志 */}
          {showLogs && logs.length > 0 && (
            <div className="max-h-32 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-900 p-2.5 shrink-0">
              <pre className="text-[10px] text-green-400 font-mono whitespace-pre-wrap leading-relaxed">
                {logs.join("\n")}
              </pre>
            </div>
          )}

          {/* JSON 展示 */}
          <div className="flex-1 overflow-auto rounded-lg bg-zinc-900 p-4">
            {isGenerating ? (
              <div className="flex flex-col items-center justify-center h-full text-center gap-3">
                <svg className="animate-spin h-8 w-8 text-green-400" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <p className="text-sm text-zinc-400 font-mono">4路并行生成中，请稍候...</p>
              </div>
            ) : hasContent ? (
              <pre
                id="json-output"
                className="text-sm text-green-400 font-mono whitespace-pre-wrap break-all leading-relaxed"
              >
                {jsonString}
              </pre>
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-center gap-2">
                <svg className="w-8 h-8 text-zinc-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17.25 6.75L22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3l-4.5 16.5" />
                </svg>
                <p className="text-sm text-zinc-500 font-mono">点击「一键生成剧本」后</p>
                <p className="text-xs text-zinc-600">SEEDANCE JSON 将在此实时显示</p>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
