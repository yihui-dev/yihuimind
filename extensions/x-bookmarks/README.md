# YihuiMind · X 收藏同步 / X Bookmarks Sync

把 X 收藏的正文、作者、配图和原链接存进本机的 YihuiMind。完整说明见 [X 收藏同步](../../content/docs/yihuimind/x-bookmarks.md)。

A browser extension that archives your X bookmarks into your **local** YihuiMind workspace (the popup is currently Chinese-only).

1. Run `pnpm dev`.
2. Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select this folder. Requires Chrome 121+. For Firefox 128+, run `pnpm ext:firefox` and load `dist/x-bookmarks-firefox/manifest.json` from `about:debugging`.
3. Open [X History](https://x.com/i/history) → **Bookmarks**, then click the extension. Buttons, top to bottom: sync latest, verify one page, resume, rescan everything, stop.
4. Browse the result at `http://localhost:4400/x-bookmarks`.

**Before you use it**: this reads the same private endpoint the X website uses, not the official API. It may break when X changes, and may not comply with X's Terms of Service. Requests are paced (one page every 18–23 seconds, 20 pages per run) and stop on any error, but account risk cannot be ruled out. Data is only written to `127.0.0.1` and stored in the Git-ignored `.yihuimind-data/x-bookmarks.json`; your X credentials never leave the X page.

Port, multiple accounts, and other options are covered in the guide linked above.
