import fs from "node:fs";
import { SarvamAIClient } from "sarvamai";

if (fs.existsSync(".env")) process.loadEnvFile(".env");
else if (fs.existsSync(".env.local")) process.loadEnvFile(".env.local");

const apiKey = process.env.SARVAM_API_KEY;
if (!apiKey) {
  console.error("SARVAM_API_KEY is missing. Paste your key into .env (or .env.local) and run again.");
  process.exit(1);
}

const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

const response = await client.chat.completions({
  model: "sarvam-105b",
  messages: [{ role: "user", content: "Say hello in one short sentence." }],
});

console.log(response.choices[0]?.message?.content ?? response);
