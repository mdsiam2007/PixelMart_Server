import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";

export interface UploadedImage {
  url: string;
  displayUrl: string;
  thumbUrl: string;
}

interface ImgbbResponse {
  data?: {
    url?: string;
    display_url?: string;
    thumb?: { url?: string };
  };
  success?: boolean;
}

/**
 * ImgBB image upload proxy. The API key lives only in the backend
 * environment (`IMGBB_API_KEY`) and is never sent to, or exposed to, the
 * frontend: the browser posts base64 to this server and only receives the
 * resulting image URLs back (never the delete_url). Missing key => clean
 * 503; upstream failure => friendly 502 without the key or the raw
 * upstream error.
 */
export async function uploadImageToImgbb(
  imageBase64: string,
  name?: string,
  apiKey: string | undefined = env.imgbbApiKey,
  fetchFn: typeof fetch = fetch,
): Promise<UploadedImage> {
  if (!apiKey) {
    throw new ApiError(503, "Image upload is not configured");
  }

  const form = new FormData();
  form.append("image", imageBase64);
  if (name) form.append("name", name);

  let response: Response;
  try {
    response = await fetchFn(
      `https://api.imgbb.com/1/upload?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(30_000),
      },
    );
  } catch {
    throw new ApiError(502, "Image upload service is unreachable right now, please try again later");
  }
  if (!response.ok) {
    throw new ApiError(502, "Image upload failed, please try a different image");
  }

  const data = (await response.json().catch(() => null)) as ImgbbResponse | null;
  const url = data?.data?.url;
  if (!data?.success || !url) {
    throw new ApiError(502, "Image upload failed, please try a different image");
  }

  const displayUrl = data.data?.display_url ?? url;
  return {
    url,
    displayUrl,
    thumbUrl: data.data?.thumb?.url ?? displayUrl,
  };
}
