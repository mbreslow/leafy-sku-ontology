import { getConfig } from "../config.js";

export class LiveLlmError extends Error {
  constructor(message, { status = 502, code = "LIVE_LLM_ERROR", model = null } = {}) {
    super(message);
    this.name = "LiveLlmError";
    this.status = status;
    this.code = code;
    this.model = model;
  }
}

export async function callLiveLlm({ sku, candidates, taxonomyVersion, allConcepts }) {
  const cfg = getConfig();
  if (!cfg.llm.configured) {
    throw new LiveLlmError(
      "Live LLM mode is not configured on the server (LLM_API_KEY / OPENAI_API_KEY is unset). Switch explicitly to Replay mode or configure server credentials.",
      { status: 503, code: "LLM_NOT_CONFIGURED", model: cfg.llm.model },
    );
  }

  const systemPrompt = [
    "You are a conservative retail SKU taxonomy classifier.",
    "You MUST ONLY select conceptId values from the provided candidate list.",
    "For every selection, cite an exact field path (e.g. 'name', 'description', 'attributes.varietal') and exact substring/value from the SKU input.",
    "If the SKU describes a specific concept missing from the taxonomy (such as a specific wine varietal not in candidates), suggest the closest supported parent in suggestions and add a missingConceptProposals entry citing an existing conceptId as proposedParentId.",
    "If the SKU is ambiguous (e.g. 'House special' without dish details), return empty suggestions, uncertainty: 'high', and an abstainedReason.",
    "Return ONLY valid JSON matching this schema:",
    JSON.stringify({
      suggestions: [{ conceptId: "string", evidence: { field: "string", value: "string" }, rationale: "string" }],
      uncertainty: "low | medium | high",
      abstainedReason: "optional string",
      missingConceptProposals: [
        { proposedLabel: "string", proposedParentId: "string", evidence: { field: "string", value: "string" }, rationale: "string" },
      ],
    }),
  ].join("\n");

  const userPayload = {
    taxonomyVersion,
    sku: {
      name: sku.name,
      description: sku.description,
      attributes: sku.attributes,
      sourceMetadata: sku.sourceMetadata,
    },
    candidates: candidates.map((c) => ({
      conceptId: c._id,
      label: c.label,
      description: c.description,
      synonyms: c.synonyms,
      breadcrumb: c.breadcrumbLabels,
    })),
    validParentIdsSample: allConcepts.slice(0, 25).map((c) => ({ id: c._id, label: c.label })),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.llm.timeoutMs);
  const started = performance.now();

  try {
    const response = await fetch(`${cfg.llm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.llm.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.llm.model,
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify(userPayload) },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new LiveLlmError(
        `Live LLM endpoint returned HTTP ${response.status}: ${errBody.slice(0, 200)}`,
        { status: 502, code: "LLM_HTTP_ERROR", model: cfg.llm.model },
      );
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content || typeof content !== "string") {
      throw new LiveLlmError("Live LLM response missing JSON message content.", {
        status: 502,
        code: "LLM_EMPTY_RESPONSE",
        model: cfg.llm.model,
      });
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new LiveLlmError("Live LLM returned non-JSON content.", {
        status: 502,
        code: "LLM_INVALID_JSON",
        model: cfg.llm.model,
      });
    }

    return {
      output: parsed,
      modelInfo: {
        model: data.model || cfg.llm.model,
        promptVersion: "live-prompt-v1",
        latencyMs: Number((performance.now() - started).toFixed(2)),
      },
    };
  } catch (err) {
    if (err instanceof LiveLlmError) throw err;
    if (err.name === "AbortError") {
      throw new LiveLlmError(`Live LLM request timed out after ${cfg.llm.timeoutMs} ms.`, {
        status: 504,
        code: "LLM_TIMEOUT",
        model: cfg.llm.model,
      });
    }
    throw new LiveLlmError(`Live LLM call failed: ${err.message}`, {
      status: 502,
      code: "LLM_NETWORK_ERROR",
      model: cfg.llm.model,
    });
  } finally {
    clearTimeout(timer);
  }
}
