"use client";

import { ImageResolutionPicker } from "@/components/image-generation/ImageResolutionPicker";
import { calculateImageCredits, defaultImageOptions } from "@/config/image";

import { useState, useCallback } from "react";
import { AnimateImage } from "@/components/image-generation/AnimateImage";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Image as ImageIcon,
  Sparkles,
  Download,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { TaskProgress } from "@/components/kie";

interface GeneratedImage {
  url: string;
  taskId: string;
}

export default function ImageGenPage() {
  const [imageOptions, setImageOptions] = useState(defaultImageOptions);
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState("16:9");
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null);
  const [generatedImages, setGeneratedImages] = useState<GeneratedImage[]>([]);



  const handleGenerate = async () => {
    if (!prompt.trim()) {
      toast.error("Please enter a prompt");
      return;
    }

    setIsGenerating(true);
    try {
      const response = await fetch("/api/kie/image", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          modelId: imageOptions.modelId,
          resolution: imageOptions.resolution,
          prompt,
          aspectRatio,
        }),
      });

      const result = await response.json();

      if (!result.success) {
        throw new Error(result.error);
      }

      setActiveTaskId(result.data.taskId);
      toast.success("Image generation started!");
    } catch (error) {
      console.error(error);
      toast.error("Failed to start generation");
      setIsGenerating(false);
    }
  };

  const handleComplete = useCallback((resultUrls: string[]) => {
    resultUrls.forEach((url) => {
      setGeneratedImages((prev) => [
        { url, taskId: activeTaskId || "" },
        ...prev,
      ]);
    });
    setActiveTaskId(null);
    setIsGenerating(false);
    toast.success("Image generated!");
  }, [activeTaskId]);

  const handleError = useCallback(() => {
    setActiveTaskId(null);
    setIsGenerating(false);
    toast.error("Generation failed");
  }, []);

  return (
    <div className="container max-w-6xl py-6">
      <div className="mb-6">
        <h1 className="text-3xl font-bold flex items-center gap-2">
          <ImageIcon className="h-8 w-8" />
          Image Generation
        </h1>
        <p className="text-muted-foreground">
          Choose Nano Banana 3 (up to 8K) or Nano Banana Pro (up to 4K).
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Generation Form */}
        <Card>
          <CardHeader>
            <CardTitle>Create Image</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ImageResolutionPicker value={imageOptions} onChange={setImageOptions} disabled={isGenerating} />

            {/* Prompt */}
            <div>
              <Label>Prompt</Label>
              <Textarea
                placeholder="Describe the image you want to generate..."
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="min-h-32"
              />
            </div>

            {/* Aspect Ratio */}
            <div>
              <Label>Aspect Ratio</Label>
              <Select value={aspectRatio} onValueChange={setAspectRatio}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1:1">Square (1:1)</SelectItem>
                  <SelectItem value="16:9">Landscape (16:9)</SelectItem>
                  <SelectItem value="9:16">Portrait (9:16)</SelectItem>
                  <SelectItem value="4:3">Standard (4:3)</SelectItem>
                  <SelectItem value="3:4">Portrait (3:4)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Generate Button */}
            <Button
              onClick={handleGenerate}
              disabled={isGenerating || !prompt.trim()}
              className="w-full"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Sparkles className="mr-2 h-4 w-4" />
                  Generate ({calculateImageCredits(imageOptions.modelId, imageOptions.resolution)} credits)
                </>
              )}
            </Button>

            {/* Active Task Progress */}
            {activeTaskId && (
              <TaskProgress
                taskId={activeTaskId}
                type="image"
                modelId={imageOptions.modelId}
                onComplete={handleComplete}
                onError={handleError}
              />
            )}
          </CardContent>
        </Card>

        {/* Generated Images */}
        <Card>
          <CardHeader>
            <CardTitle>Generated Images</CardTitle>
          </CardHeader>
          <CardContent>
            {generatedImages.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <ImageIcon className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>Your generated images will appear here</p>
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-4">
                {generatedImages.map((img, index) => (
                  <div
                    key={index}
                    className="relative group rounded-lg overflow-hidden border"
                  >
                    <div className="relative">
                    <img
                      src={img.url}
                      alt={`AI generated image ${index + 1}`}
                      className="w-full aspect-square object-cover"
                    />
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                      <a
                        href={img.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <Button size="icon" variant="secondary">
                          <ExternalLink className="h-4 w-4" />
                        </Button>
                      </a>
                      <a href={img.url} download>
                        <Button size="icon" variant="secondary">
                          <Download className="h-4 w-4" />
                        </Button>
                      </a>
                    </div>
                    </div>
                    <AnimateImage source={img.url} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
