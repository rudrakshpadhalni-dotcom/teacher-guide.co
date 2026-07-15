// This route runs on the server only. The browser never sees the API key.
// It receives { system, messages } from the app and forwards a properly
// authenticated request to Anthropic's Messages API.

const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5";
const MAX_TOKENS = 1024;

export async function POST(req) {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    return Response.json(
      {
        error:
          "This server is missing an ANTHROPIC_API_KEY. Add one in your hosting provider's environment variables (see README.md), then redeploy.",
      },
      { status: 500 }
    );
  }

  let body;
  try {
    body = await req.json();
  } catch (e) {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  const { system, messages } = body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return Response.json({ error: "No messages provided." }, { status: 400 });
  }

  try {
    const upstream = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system: system || undefined,
        messages,
      }),
    });

    const data = await upstream.json();

    if (!upstream.ok) {
      const message = (data && data.error && data.error.message) || "The AI provider returned an error.";
      return Response.json({ error: message }, { status: upstream.status });
    }

    return Response.json(data, { status: 200 });
  } catch (e) {
    return Response.json({ error: "Could not reach the AI provider. Please try again." }, { status: 502 });
  }
}
