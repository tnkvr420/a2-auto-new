import { GoogleGenAI, Modality } from "@google/genai";
import type { Plan, Result, Background, Style, Angle } from '../types';
import { A2AUTO_LOGO_BASE64 } from "../constants";

// This service uses the Gemini API.
// The API key is handled by the environment, not the user.
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });

// Descriptors to add variety to prompts
const backgroundDescriptors: Record<Background, string[]> = {
    dealer_showroom: ["in a modern, bright, and spacious showroom with spotlights", "in a luxury dealership with polished floors and high ceilings", "in a clean, minimalist showroom setting", "in a showroom with large windows showing a city scene outside"],
    urban_street: ["on a bustling city street at daytime with modern architecture", "on a wet street at night reflecting neon lights", "in a gritty, artistic alleyway with graffiti", "parked on a quiet, upscale urban residential street"],
    coastal_highway: ["driving on a winding coastal highway on a sunny day with the ocean on one side", "parked at a scenic overlook on a coastal road during sunset", "on a highway next to a dramatic, cliffy coastline", "on a coastal road with palm trees"],
    mountain_pass: ["on a winding mountain road surrounded by pine trees", "at a scenic viewpoint in the mountains with a valley below", "on a snowy mountain pass in winter", "on a mountain road during autumn with colorful foliage"],
    night_city: ["parked under vibrant neon signs in a futuristic city", "on a bridge with a sparkling city skyline in the background", "on a busy street at night with light trails from other cars", "in a quiet, rain-slicked city street at night"],
    white_cyclorama: ["in a clean, seamless white cyclorama studio with soft, even lighting", "in a white studio with a single, dramatic spotlight", "on a reflective white floor in a studio setting", "in a vast, infinite white void"],
};

const styleDescriptors: Record<Style, string[]> = {
    photoreal: ["with natural, soft lighting", "with a shallow depth of field, focusing on the car", "with crisp, sharp details and realistic textures", "shot with a professional DSLR camera look"],
    glossy_ad: ["with dramatic, high-contrast lighting to highlight the car's curves", "with a wet-look pavement for sleek reflections", "with a polished, ultra-high-resolution magazine advertisement feel", "with a slightly heroic, low-angle shot"],
    cinematic: ["with a wide-angle anamorphic lens flare", "with a moody, cinematic color grade (e.g., teal and orange)", "in a cinematic widescreen aspect ratio, with film grain", "with dramatic shadows and a sense of atmosphere"],
    social_square: ["perfectly framed for social media, vibrant and eye-catching", "with bright, poppy colors and high saturation", "with a clean, modern aesthetic suitable for an Instagram feed", "with space for text overlays"],
    story_vertical: ["composed for a vertical story format, drawing the eye upwards", "dynamic and engaging for a short-form video feel", "with bold colors and a clear focal point on the car", "designed to capture attention instantly on a mobile device"],
};

// Helper to get a random element from an array
const getRandomElement = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];

// Helper function to build a dynamic prompt
const buildDynamicPrompt = (angle: Angle, background: Background, style: Style): string => {
    const bgDesc = getRandomElement(backgroundDescriptors[background] || []);
    const styleDesc = getRandomElement(styleDescriptors[style] || []);

    return `**CRITICAL:** You are editing a photo of a specific car. Use the provided reference image(s) to generate a new image of the **EXACT SAME CAR**. It is essential to preserve every detail perfectly: the make, model, exact color and paint finish, trim level, and specific wheel design. Do not change the car.
- Camera Angle: ${angle.replace(/_/g, ' ')}
- Background: ${background.replace(/_/g, ' ')}, specifically ${bgDesc}.
- Style: ${style.replace(/_/g, ' ')}, with a ${styleDesc} feel. The final image must be photorealistic.
- Important: Remove any people or license plates. Ensure shadows and reflections are realistic for the new scene. Do not distort the car's body, proportions, or panel gaps.`;
};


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
            watermarkImage.onerror = () => reject(new Error('Failed to load watermark image. The base64 string might be corrupt.'));
            watermarkImage.src = A2AUTO_LOGO_BASE64;
        };
        mainImage.onerror = () => reject(new Error('Failed to load main image for watermarking.'));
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

            // A more explicit and dynamic prompt to ensure the car's identity is preserved and to add variety.
            const prompt = buildDynamicPrompt(angle, background, style);
            
            const startTime = Date.now();
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash-image',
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
                        console.error("Failed to apply watermark:", e instanceof Error ? e.message : String(e));
                        // Continue without watermark if it fails
                    }
                }
                
                const result: Result = {
                    id: crypto.randomUUID(),
                    angle,
                    background,
                    style,
                    size,
                    cdn_url: imageUrl,
                    seed: 0, // Not applicable for this model
                    model_version: "gemini-2.5-flash-image",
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

export async function regenerateImage(
    baseResult: Result,
    newConfig: { background?: Background; style?: Style },
    files: File[],
    watermark: boolean
): Promise<Result | null> {
    try {
        const referenceImageParts = await Promise.all(files.map(fileToGenerativePart));

        const angle = baseResult.angle;
        const size = baseResult.size;
        const background = newConfig.background || baseResult.background;
        const style = newConfig.style || baseResult.style;

        const prompt = buildDynamicPrompt(angle, background, style);

        const startTime = Date.now();
        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash-image',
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

            if (watermark) {
                try {
                    imageUrl = await applyWatermark(imageUrl);
                } catch (e) {
                    console.error("Failed to apply watermark during regeneration:", e instanceof Error ? e.message : String(e));
                }
            }
            
            const newResult: Result = {
                id: crypto.randomUUID(),
                angle,
                background,
                style,
                size,
                cdn_url: imageUrl,
                seed: 0,
                model_version: "gemini-2.5-flash-image",
                latency_ms,
                audit: {
                    prompt,
                    negative_prompt: "artifacts, warping, distorted panels, changed car details",
                    guidance_scale: 0,
                },
            };
            return newResult;
        } else {
             console.warn(`No image part found in regeneration response for task.`);
             return null;
        }

    } catch (error) {
        console.error("An error occurred during image regeneration:", error);
        return null;
    }
}

export async function regenerateMultiple(
    baseResult: Result,
    newAngles: Angle[],
    files: File[],
    watermark: boolean,
    onResult: (result: Result) => void
): Promise<{ ok: boolean, error?: string }> {
    try {
        const referenceImageParts = await Promise.all(files.map(fileToGenerativePart));

        const background = baseResult.background;
        const style = baseResult.style;

        for (const angle of newAngles) {
            // We can reuse the same size as the original for consistency
            const size = baseResult.size; 
            const prompt = buildDynamicPrompt(angle, background, style);
            
            const startTime = Date.now();
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash-image',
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
                let imageUrl = `data:${imagePart.inlineData.mimeType};base64,${imagePart.inlineData.data}`;
                if (watermark) {
                    imageUrl = await applyWatermark(imageUrl);
                }
                
                const newResult: Result = {
                    id: crypto.randomUUID(),
                    angle,
                    background,
                    style,
                    size,
                    cdn_url: imageUrl,
                    seed: 0,
                    model_version: "gemini-2.5-flash-image",
                    latency_ms,
                    audit: {
                        prompt,
                        negative_prompt: "artifacts, warping, distorted panels, changed car details",
                        guidance_scale: 0,
                    },
                };
                onResult(newResult);
            } else {
                console.warn(`No image part found in multi-regeneration for angle ${angle}.`);
            }
        }
        return { ok: true };
    } catch (error) {
        console.error("An error occurred during multiple image regeneration:", error);
        return { ok: false, error: (error as Error).message || "An unknown error occurred" };
    }
}

/**
 * Uses a vision model to suggest a prompt for video generation in a single, efficient call.
 */
export async function suggestVideoPrompt(
    startImage: { base64: string; mimeType: string },
    endImage: { base64: string; mimeType: string } | null
): Promise<string> {
    const parts: any[] = [
        {
            text: `You are an AI assistant for a video generation tool. Your task is to write a creative, descriptive, and cinematic prompt. The output must be only the prompt text itself, without any preamble.`
        },
        { inlineData: { data: startImage.base64, mimeType: startImage.mimeType } },
    ];

    if (endImage) {
        parts.push({ text: `This is the starting scene.` });
        parts.push({ inlineData: { data: endImage.base64, mimeType: endImage.mimeType } });
        parts.push({ text: `This is the ending scene. Combine these into a single, fluid prompt focusing on the car's journey or transformation between the two scenes. Example: 'Starting in a bright, modern showroom, the car drives out onto a winding coastal highway under a beautiful sunset.'` });
    } else {
        parts.push({ text: `Based on the provided start image, create a prompt that describes a dynamic action. The car should be the main subject. Example: 'A cinematic shot of the car driving through a neon-lit city at night.'` });
    }

    const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: { parts },
    });
    // Clean up potential markdown or quotes
    return response.text.replace(/^["']|["']$/g, '').trim();
}

/**
 * Acts as an "AI Creative Director" to validate and improve a video prompt.
 */
export async function validateAndImprovePrompt(prompt: string): Promise<{ passes: boolean, improvedPrompt: string }> {
    const validationPrompt = `You are an AI Creative Director for a car dealership video tool. Your goal is to ensure every video is cinematic, exciting, and professional.
    Analyze the following user-provided prompt: "${prompt}"
    
    Check for these criteria:
    1.  **Cinematic Quality**: Does it describe camera movements (e.g., "drone shot", "low-angle tracking shot"), lighting ("golden hour", "neon-lit"), or a professional tone?
    2.  **Action & Speed**: Does it imply movement? The car should not be static or moving slowly unless for a specific dramatic effect. It should feel fast-paced and energetic.
    3.  **Clarity & Detail**: Is the prompt clear and descriptive enough for an AI video generator?
    
    If the prompt is already excellent, respond with:
    PASS: The original prompt.
    
    If the prompt could be improved, revise it to be more dynamic and cinematic. Do not change the core user intent, but enhance it. Respond with:
    IMPROVE: Your new, improved prompt.
    
    Now, analyze the user's prompt.`;

    const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: validationPrompt,
    });
    const resultText = response.text.trim();
    
    if (resultText.startsWith("PASS:")) {
        return { passes: true, improvedPrompt: resultText.substring(5).trim() };
    } else if (resultText.startsWith("IMPROVE:")) {
        return { passes: false, improvedPrompt: resultText.substring(8).trim() };
    } else {
        // Fallback if the model doesn't follow instructions perfectly
        return { passes: true, improvedPrompt: prompt }; 
    }
}


export async function generateVideo(
    prompt: string,
    startImage: { base64: string; mimeType: string },
    onProgress: (status: string) => void
): Promise<string | null> {
    try {
        onProgress("Starting video generation...");
        let operation = await ai.models.generateVideos({
            model: 'veo-2.0-generate-001',
            prompt: prompt,
            image: {
                imageBytes: startImage.base64,
                mimeType: startImage.mimeType,
            },
            config: {
                numberOfVideos: 1
            }
        });

        onProgress("Generation in progress... This may take a few minutes.");

        while (!operation.done) {
            await new Promise(resolve => setTimeout(resolve, 10000)); // Poll every 10 seconds
            onProgress("Checking status...");
            operation = await ai.operations.getVideosOperation({ operation: operation });
        }

        if (operation.error) {
            throw new Error(operation.error.message);
        }

        const downloadLink = operation.response?.generatedVideos?.[0]?.video?.uri;
        if (!downloadLink) {
            throw new Error("No video URI found in the response.");
        }
        
        onProgress("Fetching video data...");
        return downloadLink;

    } catch (error) {
        console.error("An error occurred during video generation:", error);
        const errorMessage = error instanceof Error ? error.message : "An unknown error occurred";
        onProgress(`Error: ${errorMessage}`);
        throw new Error(errorMessage);
    }
}
