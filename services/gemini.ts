import axios from "axios";

// Put a NEW Gemini key here (the old one was exposed). Keys inside an app can be extracted,
// so restrict this one in Google AI Studio / Cloud Console, or move the call to your server later.
const GEMINI_API_KEY =
  process.env.EXPO_PUBLIC_GEMINI_API_KEY || "PASTE_YOUR_KEY_HERE";

// Tried in order. If one is overloaded, the next one is used.
// Replace with current names from https://ai.google.dev/gemini-api/docs/models if you get a 404.
const GEMINI_MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest"];

const geminiUrl = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type AskGeminiOptions = {
  system: string; // instructions for the model
  prompt: string; // the user message
  json?: boolean; // ask Gemini to reply with raw JSON (no markdown fences)
};

// Same approach as AiChatScreen: for each model try up to 3 times, waiting longer after each
// 503/429, then move on to the next model. Returns the reply text or throws an Error.
export const askGemini = async ({
  system,
  prompt,
  json = false,
}: AskGeminiOptions): Promise<string> => {
  if (!GEMINI_API_KEY || GEMINI_API_KEY.startsWith("PASTE_")) {
    throw new Error("The Gemini API key is not set in gemini.ts.");
  }

  const body = {
    system_instruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    ...(json && { generationConfig: { responseMimeType: "application/json" } }),
  };

  const headers = {
    "Content-Type": "application/json",
    "x-goog-api-key": GEMINI_API_KEY,
  };

  for (const model of GEMINI_MODELS) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await axios.post(geminiUrl(model), body, { headers });
        const text =
          res.data?.candidates?.[0]?.content?.parts
            ?.map((p: any) => p.text)
            .join("") ?? "";

        if (text) return text;
        break; // empty reply: try the next model
      } catch (error: any) {
        const status = error?.response?.status;
        console.log(
          `Gemini error (${model}, try ${attempt + 1})`,
          error?.response?.data || error,
        );

        // Only retry when the server is busy or rate limiting
        if (status === 503 || status === 429) {
          await sleep(1000 * 2 ** attempt); // 1s, 2s, 4s
          continue;
        }
        // Any other error (bad key, 404 model, bad request): try the next model
        break;
      }
    }
  }

  throw new Error(
    "The AI service is busy right now. Please try again in a minute.",
  );
};
