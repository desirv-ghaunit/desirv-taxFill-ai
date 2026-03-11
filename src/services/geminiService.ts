import { GoogleGenAI } from "@google/genai";
import { TAX_SCHEMA, TaxData } from "../types";

export async function parseTaxDocument(file: File): Promise<TaxData> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Gemini API key is not configured. Please check your environment variables.");
  }

  const ai = new GoogleGenAI({ apiKey });
  
  // Convert file to base64
  let base64Data: string;
  try {
    base64Data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        if (!result) {
          reject(new Error("Failed to read file content."));
          return;
        }
        const base64 = result.split(",")[1];
        resolve(base64);
      };
      reader.onerror = () => reject(new Error("Error reading file."));
      reader.readAsDataURL(file);
    });
  } catch (err) {
    throw new Error(`File reading failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.1-pro-preview",
      contents: [
        {
          parts: [
            {
              inlineData: {
                mimeType: file.type,
                data: base64Data,
              },
            },
            {
              text: "Extract tax information from this document. Support W-2, 1099-INT, Form 1095-A (Health Insurance Marketplace Statement), and other common tax documents. Specifically look for: 1. Income (W-2, 1099-INT), 2. Deductions (e.g., Student Loan Interest, Mortgage Interest, Charitable Contributions), 3. Credits (e.g., Child Tax Credit, Earned Income Credit), 4. Connecticut (CT) state tax information in W-2s (Box 15-17), 5. Form 1095-A details including Marketplace ID, Policy Number, Issuer, Recipient Name, SSN, DOB, Spouse details, Address, Covered Individuals, and Monthly coverage amounts. Be precise with numbers and names. Map each extracted value to the appropriate field in the provided schema.",
            },
          ],
        },
      ],
      config: {
        responseMimeType: "application/json",
        responseSchema: TAX_SCHEMA,
      },
    });

    if (!response.text) {
      throw new Error("The AI model returned an empty response. The document might be unreadable or unsupported.");
    }

    try {
      return JSON.parse(response.text) as TaxData;
    } catch (parseErr) {
      console.error("Failed to parse AI response:", response.text);
      throw new Error("Failed to process the extracted data. The document structure might be too complex.");
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("API key")) {
      throw new Error("Invalid API key. Please check your configuration.");
    }
    throw new Error(`Document processing failed: ${err instanceof Error ? err.message : "Unknown error occurred during AI analysis."}`);
  }
}
