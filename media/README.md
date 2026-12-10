# Local Media Folder (Git-Ignored)

Store heavy binary assets here so your Git repository stays fast and lightweight:

- `media/videos/` — large videos, screen recordings, rendered exports, audio
- `media/screenshots/` — product screenshots, UI captures, design references
- `media/marketing/` — social post images and raw video clips
- `media/uploads/` — default target when uploading via `/api/assets/upload` or MCP without R2/S3 configured

All files inside `media/` (except this README and `.gitkeep` placeholders) are ignored by `.gitignore`.

## Optional Cloud Offload (Cloudflare R2 / S3)

- Upload a file to your R2/S3 bucket: `pnpm asset:upload media/videos/demo.mp4 --folder videos`
- Offload large library binaries registered in `documents.json`: `pnpm asset:offload --min-mb 2 --apply`
- Or set `YIHUIMIND_MEDIA_DIR=/path/to/external-drive/yihuimind-media` in `.env.local` to store local media on another disk.
