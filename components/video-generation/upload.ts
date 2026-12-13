export async function uploadImage(blob: Blob) {
  const response = await fetch("/api/generation/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: blob.type, size: blob.size }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Upload failed");
  if (result.data.inline) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  const put = await fetch(result.data.presignedUrl, {
    method: "PUT",
    headers: { "Content-Type": blob.type },
    body: blob,
  });
  if (!put.ok) throw new Error("Image upload failed");
  return String(result.data.publicObjectUrl);
}

export function videoBody(data: Record<string, unknown>) {
  const body = JSON.stringify(data);
  if (new Blob([body]).size > 3 * 1024 * 1024)
    throw new Error(
      "Images exceed the 3 MB inline request limit. Use smaller images or configure R2.",
    );
  return body;
}
