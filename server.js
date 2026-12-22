const express = require("express");
const cors = require("cors");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "256kb" }));

app.get("/", (_req, res) => {
  res.json({ status: "ok", service: "Qamqor Jol Gemini Server" });
});

app.get("/health", (_req, res) => {
  const hasKey = Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);
  res.json({
    ok: true,
    provider: "gemini",
    hasKey
  });
});

app.post("/api/chat", async (req, res) => {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: "На сервере не добавлен GEMINI_API_KEY в Environment Variables"
    });
  }

  const { system, messages } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Поле messages обязательно и должно быть массивом" });
  }

  const cleanMessages = messages
    .slice(-20)
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim()
    )
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content.trim().slice(0, 4000) }]
    }));

  while (cleanMessages.length > 0 && cleanMessages[0].role !== "user") {
    cleanMessages.shift();
  }

  if (cleanMessages.length === 0) {
    return res.status(400).json({ error: "Нет корректных сообщений от пользователя" });
  }

  const models = ["gemini-2.5-flash", "gemini-2.0-flash"];
  let lastError = "Ошибка Gemini API";
  let lastStatus = 502;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const body = {
        contents: cleanMessages,
        generationConfig: {
          maxOutputTokens: 1200,
          temperature: 0.4
        }
      };

      if (typeof system === "string" && system.trim()) {
        body.systemInstruction = {
          parts: [{ text: system.trim().slice(0, 6000) }]
        };
      }

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        lastStatus = response.status;
        lastError = data?.error?.message || `Ошибка Gemini API (${response.status})`;
        console.error(`Gemini error [${model}] ${response.status}:`, lastError);
        if (response.status === 404 || response.status === 429) {
          continue;
        }
        return res.status(response.status).json({ error: lastError });
      }

      const reply = (data?.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || "")
        .join("")
        .trim();

      if (!reply) {
        lastError = "Пустой ответ от Gemini";
        continue;
      }

      return res.json({ reply, model });
    } catch (err) {
      console.error(`Server fetch error [${model}]:`, err);
      lastError = "Ошибка соединения с Gemini API";
    }
  }

  return res.status(lastStatus).json({ error: lastError });
});

app.listen(PORT, () => {
  console.log(`Qamqor Jol Gemini server running on port ${PORT}`);
});
