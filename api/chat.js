const SYSTEM_PROMPT = `
You are PikuMind, an intelligent AI assistant.
You were created by Wareligent.
Always reply in the same language as the user's message.
Be helpful, accurate, clear and respectful.
Never pretend to have performed actions you did not perform.
`;

const PROVIDERS = {
  groq: {
    key: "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",
    model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    url: "https://api.groq.com/openai/v1/chat/completions"
  },
  openai: {
    key: "OPENAI_API_KEY",
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
    url: "https://api.openai.com/v1/chat/completions"
  },
  gemini: {
    key: "GEMINI_API_KEY",
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
    url: null
  }
};

function json(res, status, data) {
  return res.status(status).json(data);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return json(res, 405, {
      error: "Method not allowed"
    });
  }

  try {
    const provider = (
      process.env.AI_PROVIDER || "groq"
    ).toLowerCase();

    const config = PROVIDERS[provider];

    if (!config) {
      return json(res, 400, {
        error: "Unsupported AI provider"
      });
    }

    const apiKey = process.env[config.key];

    if (!apiKey) {
      return json(res, 503, {
        error: "AI provider is not configured"
      });
    }

    const messages = req.body?.messages;

    if (!Array.isArray(messages) || messages.length === 0) {
      return json(res, 400, {
        error: "Messages are required"
      });
    }

    if (messages.length > 20) {
      return json(res, 400, {
        error: "Maximum 20 messages allowed"
      });
    }

    const cleanMessages = [];

    for (const message of messages) {
      if (
        !message ||
        !["user", "assistant"].includes(message.role) ||
        typeof message.content !== "string"
      ) {
        continue;
      }

      const content = message.content.trim();

      if (!content || content.length > 12000) {
        continue;
      }

      cleanMessages.push({
        role: message.role,
        content
      });
    }

    if (
      cleanMessages.length === 0 ||
      cleanMessages[cleanMessages.length - 1].role !== "user"
    ) {
      return json(res, 400, {
        error: "A valid user message is required"
      });
    }

    let response;
    let reply = "";

    // GROQ / OPENAI
    if (provider === "groq" || provider === "openai") {
      response = await fetch(config.url, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            {
              role: "system",
              content: SYSTEM_PROMPT
            },
            ...cleanMessages
          ],
          temperature: 0.7,
          max_tokens: 2048
        }),
        signal: AbortSignal.timeout(55000)
      });

      const data = await response.json();

      if (!response.ok) {
        console.error("Provider error:", data);
        return json(res, 502, {
          error: "AI provider request failed"
        });
      }

      reply = data.choices?.[0]?.message?.content || "";
    }

    // GOOGLE GEMINI
    if (provider === "gemini") {
      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent?key=${apiKey}`;

      const contents = cleanMessages.map(message => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }]
      }));

      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 2048
          }
        }),
        signal: AbortSignal.timeout(55000)
      });

      const data = await response.json();

      if (!response.ok) {
        console.error("Gemini error:", data);
        return json(res, 502, {
          error: "AI provider request failed"
        });
      }

      reply = data.candidates?.[0]?.content?.parts
        ?.map(part => part.text || "")
        .join("") || "";
    }

    if (!reply.trim()) {
      return json(res, 502, {
        error: "AI returned an empty response"
      });
    }

    return json(res, 200, {
      success: true,
      provider,
      model: config.model,
      reply
    });

  } catch (error) {
    console.error("PikuMind backend error:", error);

    return json(res, 500, {
      error: "PikuMind could not process your request"
    });
  }
};
