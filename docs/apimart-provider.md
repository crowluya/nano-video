# APIMart video provider

The Veo 3.1 Fast generator uses Kie by default. Set `VEO_VIDEO_PROVIDER=apimart` and configure `APIMART_API_KEY` on the server to send compatible new jobs to APIMart. Keep `KIE_API_KEY` configured for other Kie models and Veo requests with four reference images. Set `VEO_VIDEO_PROVIDER=kie` to route new jobs back to Kie. Keep the APIMart key available while existing APIMart jobs are still being polled.

Both providers use server-side Bearer authentication. The app presents the same model and credit cost for both providers.

| Operation | Kie Veo | APIMart Veo |
| --- | --- | --- |
| Submit | `POST /api/v1/veo/generate` with `model: veo3_fast` | `POST /v1/videos/generations` with `model: veo3.1-fast`, `duration: 8`, `resolution: 720p` |
| Input images | Kie base64 upload, then `imageUrls` | Multipart `POST /v1/uploads/images?retention_days=3`, then `image_urls` in input order |
| Task ID | `data.taskId` | `data[0].task_id` |
| Poll | `GET /api/v1/veo/record-info?taskId=…` | `GET /v1/tasks/{task_id}` |
| Read completed video | `data.response.resultUrls` | `data.result.videos[].url[]` |

For APIMart, a text prompt omits images, one image uses `image_urls`, two frames use `generation_type: frame`, and reference images use `generation_type: reference`. APIMart accepts JPEG, PNG and WebP images up to 10 MB each, with a maximum of three. The app retains its landscape requirement for reference mode. APIMart's upload quota is separate from generation. The Veo API reference lists generated links as valid for 24 hours.

The status route uses the task ID assigned at submission to select the upstream and verifies ownership for APIMart tasks. Confirmed failed or cancelled tasks use the existing credit refund flow. A temporary status request failure keeps the task polling.

Run `pnpm exec tsx --test tests/apimart-video.test.ts` to check the HTTP contract with fixtures. In a preview environment with a dedicated APIMart key, use the generator to verify text, single-image, and first/last-frame output before enabling it in production.

[APIMart Veo reference](https://docs.apimart.ai/en/api-reference/videos/veo3/generation) · [Upload API](https://docs.apimart.ai/en/api-reference/uploads/images) · [Task status API](https://docs.apimart.ai/en/api-reference/tasks/status) · [Video response example](https://apimart.ai/model/video)
