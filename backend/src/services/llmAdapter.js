import { getConfig } from "../config.js";
import { loadCatalog } from "./modelService.js";

const modelsWithoutTemperature = new Set();

function shouldOmitTemperature(modelId) {
  if (modelsWithoutTemperature.has(modelId)) return true;
  const entry = loadCatalog().models.find((m) => m.gatewayId === modelId);
  return Boolean(entry?.capabilities?.reasoning);
}

export class LiveLlmError extends Error {
  constructor(message, { status = 502, code = "LIVE_LLM_ERROR", model = null } = {}) {
    super(message);
    this.name = "LiveLlmError";
    this.status = status;
    this.code = code;
    this.model = model;
  }
}

export function buildLiveLlmRequest({ sku, candidates, taxonomyVersion, allConcepts }) {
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

  return { systemPrompt, userPayload };
}

export async function callLiveLlm({ sku, candidates, taxonomyVersion, allConcepts, model: requestedModel = null }) {
  const cfg = getConfig();
  const model = requestedModel || getConfig().llm.model;
  if (!cfg.llm.configured) {
    throw new LiveLlmError(
      "Live LLM mode is not configured on the server (AI_GATEWAY_API_KEY / LLM_API_KEY / OPENAI_API_KEY is unset). Switch explicitly to Replay mode or configure server credentials.",
      { status: 503, code: "LLM_NOT_CONFIGURED", model: model },
    );
  }

  const { systemPrompt, userPayload } = buildLiveLlmRequest({
    sku,
    candidates,
    taxonomyVersion,
    allConcepts,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.llm.timeoutMs);
  const started = performance.now();

  const sendRequest = (includeTemperature) => {
    const payload = {
      model,
      ...(includeTemperature ? { temperature: 0 } : {}),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: JSON.stringify(userPayload) },
      ],
    };
    return fetch(`${cfg.llm.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.llm.apiKey}`,
        "x-api-key": cfg.llm.apiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  };

  try {
    let includeTemperature = !shouldOmitTemperature(model);
    let response = await sendRequest(includeTemperature);

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      if (response.status === 400 && includeTemperature && /temperature/i.test(errBody)) {
        modelsWithoutTemperature.add(model);
        includeTemperature = false;
        response = await sendRequest(false);
      } else {
        throw new LiveLlmError(
          `Live LLM endpoint returned HTTP ${response.status}: ${errBody.slice(0, 200)}`,
          { status: 502, code: "LLM_HTTP_ERROR", model: model },
        );
      }
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new LiveLlmError(
        `Live LLM endpoint returned HTTP ${response.status}: ${errBody.slice(0, 200)}`,
        { status: 502, code: "LLM_HTTP_ERROR", model: model },
      );
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content || typeof content !== "string") {
      throw new LiveLlmError("Live LLM response missing JSON message content.", {
        status: 502,
        code: "LLM_EMPTY_RESPONSE",
        model: model,
      });
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new LiveLlmError("Live LLM returned non-JSON content.", {
        status: 502,
        code: "LLM_INVALID_JSON",
        model: model,
      });
    }

    const latencyMs = Number((performance.now() - started).toFixed(2));
    return {
      output: parsed,
      modelInfo: {
        model: data.model || model,
        promptVersion: "live-prompt-v1",
        latencyMs,
      },
      llmCall: {
        executed: true,
        endpoint: `${cfg.llm.baseUrl}/chat/completions`,
        model: data.model || model,
        temperature: includeTemperature ? 0 : null,
        responseFormat: { type: "json_object" },
        latencyMs,
        systemPrompt,
        userPayload,
        response: parsed,
      },
    };
  } catch (err) {
    if (err instanceof LiveLlmError) throw err;
    if (err.name === "AbortError") {
      throw new LiveLlmError(`Live LLM request timed out after ${cfg.llm.timeoutMs} ms.`, {
        status: 504,
        code: "LLM_TIMEOUT",
        model: model,
      });
    }
    throw new LiveLlmError(`Live LLM call failed: ${err.message}`, {
      status: 502,
      code: "LLM_NETWORK_ERROR",
      model: model,
    });
  } finally {
    clearTimeout(timer);
  }
}
