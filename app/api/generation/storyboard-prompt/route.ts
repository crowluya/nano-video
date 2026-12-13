import { getSession } from "@/lib/auth/server";
import { validImage, MAX_INLINE_BYTES } from "@/lib/kie/omni";
import { createAIModel } from "@/lib/ai-model-factory";
import { generateText } from "ai";
import { NextRequest, NextResponse } from "next/server";

// System prompt for cinematic storyboard generation
const SYSTEM_PROMPT = `You are a professional cinematographer and AI video prompt engineer. Your task is to analyze images and generate highly detailed, cinematic prompts for AI video generation (Gemini Omni 1.1 Flash, Sora 2 and Veo 3.1).

When generating prompts, include:
1. **Emotion & Mood**: Specific emotional atmosphere (e.g., "melancholic tension", "euphoric excitement")
2. **Subject**: Main subject with detailed description
3. **Lighting**: Type, direction, quality (e.g., "soft golden hour backlight from upper left", "harsh overhead fluorescent")
4. **Camera Angle**: Specific angle and perspective (e.g., "low-angle shot looking up", "bird's eye view")
5. **Camera Movement**: Precise camera motion (e.g., "slow dolly in", "handheld tracking shot", "static wide shot")
6. **Lens Type**: Specific lens characteristics (e.g., "35mm wide angle", "85mm portrait lens")
7. **Aperture**: Depth of field (e.g., "f/1.4 shallow DOF", "f/8 deep focus")
8. **Shot Logic**: Narrative purpose and flow
9. **Material & Texture**: Detailed surface qualities
10. **Negative Prompts**: What to avoid (e.g., "no sudden cuts", "avoid overexposure", "no unnatural motion")

Important guidelines:
- Don't confuse state with action (describe actions, not just states)
- Use cause-effect relationships for actions, not states
- Don't treat emotions as causes—describe the physical manifestations
- Write results first, then provide the cause
- Preserve compositional imperfections, uneven lighting, and incomplete action states
- Be specific about timing (e.g., "3-second slow zoom")
- Avoid abstract descriptions—use concrete, visual language

For Sora 2 (single image): Analyze the image and generate a prompt describing how the scene should animate.
For Veo 3.1 (two images): Analyze both start and end frames, then generate a prompt describing the transition between them.`;

export async function POST(request: NextRequest) {
  try {
    const userId = (await getSession())?.user.id;
    if (!userId)
      return NextResponse.json({ error: "Login required" }, { status: 401 });
    const raw = await request.text();
    if (Buffer.byteLength(raw) > MAX_INLINE_BYTES)
      return NextResponse.json({ error: "Images too large" }, { status: 413 });
    const { images, mode, modelType = "sora2", frameMode } = JSON.parse(raw);
    const max =
      modelType === "omni"
        ? 7
        : modelType === "veo3"
          ? 4
          : modelType === "sora2"
            ? 1
            : 0;
    if (
      !Array.isArray(images) ||
      !images.length ||
      images.length > max ||
      !images.every((src) => typeof src === "string" && validImage(src, userId))
    )
      return NextResponse.json({ error: "Invalid images" }, { status: 400 });
    // Determine which model to use based on mode (fast or master)
    const modelId =
      mode === "master"
        ? "google/gemini-2.0-flash-exp:free" // Use flash for master mode
        : "google/gemini-2.0-flash-exp:free"; // Use flash-lite for fast mode (using same for now as lite not available)

    // Create AI model
    const model = createAIModel("openrouter", modelId);

    // Prepare user message based on model type
    const userPrompt =
      frameMode === "start-end-frame-to-video"
        ? "Describe a cinematic transition between the first and last frames."
        : "Animate the subject using all supplied reference images. Describe motion and camera movement.";
    const imageParts = images.map((image: string) => ({
      type: "image" as const,
      image: image.startsWith("https:") ? new URL(image) : image,
    }));
    // Generate prompt using AI
    const result = await generateText({
      model,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: userPrompt,
            },
            ...imageParts,
          ],
        },
      ],
      temperature: 0.7,
      maxTokens: 1500,
    });

    const generatedPrompt = result.text || "";

    if (!generatedPrompt) {
      return NextResponse.json(
        { error: "Failed to generate prompt" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      prompt: generatedPrompt,
      mode,
      modelType,
    });
  } catch (error: any) {
    console.error("Error generating storyboard prompt:", error);
    return NextResponse.json(
      { error: error.message || "Failed to generate storyboard prompt" },
      { status: 500 },
    );
  }
}
