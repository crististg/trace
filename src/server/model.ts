export function modelProviders() {
  const openRouter = process.env.OPENROUTER_API_KEY?.trim();
  const groq = process.env.GROQ_API_KEY?.trim();
  const providers = [];
  if (openRouter) providers.push({
    url: "https://openrouter.ai/api/v1/chat/completions",
    key: openRouter,
    model: process.env.OPENROUTER_MODEL?.trim() || "openai/gpt-4.1-mini",
    tokenLimit: "max_tokens",
    timeout: groq ? 20000 : 30000,
  });
  if (groq) providers.push({
    url: "https://api.groq.com/openai/v1/chat/completions",
    key: groq,
    model: process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b",
    tokenLimit: "max_completion_tokens",
    timeout: openRouter ? 15000 : 30000,
  });
  return providers;
}

export type Providers = ReturnType<typeof modelProviders>;

export async function requestJson<T>(providers: Providers, request: {
  name: string;
  system: string;
  data: object;
  schema: object;
  maxTokens: number;
  signal?: AbortSignal;
  parse: (value: unknown) => T;
}): Promise<T> {
  for (const provider of providers) {
    request.signal?.throwIfAborted();
    try {
      const timeout = AbortSignal.timeout(provider.timeout);
      const response = await fetch(provider.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${provider.key}`, "Content-Type": "application/json" },
        redirect: "error",
        signal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout,
        cache: "no-store",
        body: JSON.stringify({
          model: provider.model,
          [provider.tokenLimit]: Math.max(request.maxTokens, provider.tokenLimit === "max_tokens" ? 0 : 2048),
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: JSON.stringify(request.data) },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { name: request.name, strict: true, schema: request.schema },
          },
        }),
      });
      if (!response.ok) continue;
      return request.parse(JSON.parse((await response.json()).choices[0].message.content));
    } catch {
      // A failed request or invalid output may be retried with the fallback.
    }
  }
  throw new Error("No provider returned a valid response");
}
