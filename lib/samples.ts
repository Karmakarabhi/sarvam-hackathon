import type { LanguageCode } from "./languages";

/** Made-up recaps, so anyone can try Call Maa without recording a real call. */
export const SAMPLE_RECAPS: Record<LanguageCode, string> = {
  "bn-IN":
    "মায়ের সঙ্গে কথা হলো। গত শুক্রবার মা ডাক্তার রায়ের কাছে গিয়েছিল, প্রেশারের নতুন ওষুধ দিয়েছে। মঙ্গলবার মায়ের blood test আছে, মিতাদি সঙ্গে যাবে।",
  "hi-IN":
    "माँ से बात हुई। पिछले शुक्रवार माँ डॉक्टर रॉय के पास गई थीं, उन्होंने BP की नई दवा दी है। मंगलवार को माँ का blood test है, सुनीता दीदी साथ जाएँगी।",
  "en-IN":
    "I spoke to Maa. She saw Dr. Roy last Friday and he gave her a new blood pressure medicine. Maa's blood test is on Tuesday and Mita di will go with her.",
};
