
import { GoogleGenAI, Modality } from "@google/genai";
import type { Plan, Result } from '../types';
import { AUTO2AUTO_LOGO_BASE64 } from "../constants";

// This service uses the Gemini API.
// The API key is handled by the environment, not the user.
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

export async function getPlanSummary(plan: Plan): Promise<string> {
  const model = "gemini-2.5-flash";
  const prompt = `
    Create a simple confirmation message for generating car images.
    State the number of images, the Stock ID, and the estimated credits.
    Ask the user if they want to proceed.
    Be concise and friendly.
    DO NOT list the specific angles, backgrounds, styles, or sizes.

    Data:
    - Stock ID: ${plan.stock_id}
    - Number of images: ${plan.number_of_outputs}
    - Estimated credits: ${plan.credits_estimate}
  `;

  try {
    const response = await ai.models.generateContent({
        model,
        contents: prompt
    });
    return response.text;
  } catch (error) {
    console.error("Error generating plan summary:", error);
    return `Ready to generate ${plan.number_of_outputs} images for stock ID ${plan.stock_id}? This will use an estimated ${plan.credits_estimate} credits. Proceed?`;
  }
}

const fileToGenerativePart = async (file: File) => {
    const base64EncodedDataPromise = new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
             if (reader.result) {
                resolve((reader.result as string).split(',')[1]);
            } else {
                reject(new Error("Failed to read file."));
            }
        };
        reader.onerror = (error) => reject(error);
        reader.readAsDataURL(file);
    });
    const data = await base64EncodedDataPromise;
    return {
        inlineData: { data, mimeType: file.type },
    };
};

async function applyWatermark(base64ImageUrl: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
            return reject(new Error('Could not get canvas context'));
        }

        const mainImage = new Image();
        mainImage.onload = () => {
            canvas.width = mainImage.width;
            canvas.height = mainImage.height;
            ctx.drawImage(mainImage, 0, 0);

            const watermarkImage = new Image();
            watermarkImage.onload = () => {
                // Configuration for the watermark banner
                const padding = canvas.width * 0.02; // 2% padding
                const maxWidth = canvas.width - (padding * 2);
                const scale = maxWidth / watermarkImage.width;
                const watermarkWidth = watermarkImage.width * scale;
                const watermarkHeight = watermarkImage.height * scale;
                
                // Position at bottom center
                const x = (canvas.width - watermarkWidth) / 2;
                const y = canvas.height - watermarkHeight - padding;

                // Draw semi-transparent background for the banner
                ctx.globalAlpha = 0.7;
                ctx.fillStyle = '#000000';
                ctx.fillRect(0, y - padding / 2, canvas.width, watermarkHeight + padding);

                // Draw logo on top
                ctx.globalAlpha = 1.0; 
                ctx.drawImage(watermarkImage, x, y, watermarkWidth, watermarkHeight);
                

                resolve(canvas.toDataURL('image/png'));
            };
            watermarkImage.onerror = reject;
            watermarkImage.src = AUTO2AUTO_LOGO_BASE64;
        };
        mainImage.onerror = reject;
        mainImage.src = base64ImageUrl;
    });
}


export async function startGenerationProcess(
    plan: Plan,
    files: File[],
    onResult: (result: Result) => void
): Promise<{ ok: boolean; error?: string }> {
    console.log("Starting generation process for:", plan, "with", files.length, "files.");

    if (files.length === 0) {
        return { ok: false, error: "No reference images provided." };
    }

    try {
        // Convert all uploaded files to generative parts to give the model maximum context.
        const referenceImageParts = await Promise.all(files.map(fileToGenerativePart));
        
        // 1. Generate all unique combinations from user selections.
        const allCombinations: { angle: any; background: any; style: any; size: any }[] = [];
        for (const angle of plan.angles) {
            for (const background of plan.backgrounds) {
                for (const style of plan.styles) {
                    for (const size of plan.sizes) {
                        allCombinations.push({ angle, background, style, size });
                    }
                }
            }
        }

        // 2. Shuffle combinations for variety.
        for (let i = allCombinations.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [allCombinations[i], allCombinations[j]] = [allCombinations[j], allCombinations[i]];
        }

        // 3. Select the number of images to generate, respecting plan, unique combinations, and a hard cap.
        const numToGenerate = Math.min(plan.number_of_outputs, allCombinations.length, 24);
        const generationTasks = allCombinations.slice(0, numToGenerate);

        if (numToGenerate < plan.number_of_outputs) {
            console.warn(`Requested ${plan.number_of_outputs} images, but only ${numToGenerate} unique combinations are possible with the current settings. Generating ${numToGenerate}.`);
        }

        for (const task of generationTasks) {
            const { angle, background, style, size } = task;

            // A more explicit prompt to ensure the car's identity is preserved.
            const prompt = `**CRITICAL:** You are editing a photo of a specific car. Use the provided reference image(s) to generate a new image of the **EXACT SAME CAR**. It is essential to preserve every detail perfectly: the make, model, exact color and paint finish, trim level, and specific wheel design. Do not change the car.
- Camera Angle: ${angle.replace(/_/g, ' ')}
- Background: ${background.replace(/_/g, ' ')}
- Style: ${style.replace(/_/g, ' ')}, photorealistic
- Important: Remove any people or license plates. Ensure shadows and reflections are realistic for the new scene. Do not distort the car's body, proportions, or panel gaps.`;
            
            const startTime = Date.now();
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash-image-preview',
                contents: {
                    parts: [...referenceImageParts, { text: prompt }],
                },
                config: {
                    responseModalities: [Modality.IMAGE, Modality.TEXT],
                },
            });
            const latency_ms = Date.now() - startTime;

            const imagePart = response.candidates?.[0]?.content?.parts?.find(p => p.inlineData);

            if (imagePart?.inlineData) {
                const base64ImageBytes: string = imagePart.inlineData.data;
                let imageUrl = `data:${imagePart.inlineData.mimeType};base64,${base64ImageBytes}`;

                if (plan.watermark) {
                    try {
                        imageUrl = await applyWatermark(imageUrl);
                    } catch (e) {
                        console.error("Failed to apply watermark", e);
                        // Continue without watermark if it fails
                    }
                }
                
                const result: Result = {
                    angle,
                    background,
                    style,
                    size,
                    cdn_url: imageUrl,
                    seed: 0, // Not applicable for this model
                    model_version: "gemini-2.5-flash-image-preview",
                    latency_ms,
                    audit: {
                        prompt,
                        negative_prompt: "artifacts, warping, distorted panels, changed car details",
                        guidance_scale: 0, // Not applicable
                    },
                };
                onResult(result);
            } else {
                 console.warn(`No image part found in response for task ${JSON.stringify(task)}.`);
            }
        }
        return { ok: true };
    } catch (error) {
        console.error("An error occurred during the generation process:", error);
        return { ok: false, error: (error as Error).message || "An unknown error occurred" };
    }
}
