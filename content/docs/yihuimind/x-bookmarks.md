---
title: X 收藏同步
description: 安装浏览器插件，把 X 收藏的正文、作者、配图与原链接存进本机知识库。
---

# X 收藏同步

在 X 上点的收藏，很容易再也找不到。装上这个插件，它们会存进你自己的电脑，你能搜，你的 AI Agent 也能直接读。

## 1. 安装插件（Chrome / Edge）

1. 打开 `chrome://extensions`，开启右上角的「开发者模式」。
2. 点「加载已解压的扩展程序」，选择仓库里的 `extensions/x-bookmarks` 文件夹。

需要 Chrome 121 或更新版本。

## 2. 第一次同步

1. 运行 `pnpm dev`，保持 YihuiMind 开着。
2. 登录 X，打开 [History](https://x.com/i/history)，切到 **Bookmarks**。
3. 点插件，先选「仅验证一页」，确认能存下来。
4. 再点「继续上次同步」，把剩下的收藏读完。
5. 打开 [X 收藏](/x-bookmarks) 查看。

每 18–23 秒读一页，每轮最多 20 页。没读完就再点一次「继续上次同步」。同步时不要关掉 X 的收藏页。

以后有新收藏，点「同步最新收藏」就行，已经存过的会自动跳过。

> 改过端口的话，在插件里把「本机端口」改成一样的。

## 3. Firefox

1. 运行 `pnpm ext:firefox`，会生成 `dist/x-bookmarks-firefox/`。
2. 打开 `about:debugging#/runtime/this-firefox`，点「临时加载附加组件」，选择里面的 `manifest.json`。

需要 Firefox 128 或更新版本。临时加载在 Firefox 重启后会失效，需要重新加载。

## 4. 让 Agent 用起来

收藏存在 `.yihuimind-data/x-bookmarks.json`，直接告诉 Agent：

> 从我的 X 收藏里，找出和「定价」有关的帖子，总结 5 个要点，附上原链接。

在页面上，也可以把一条收藏一键加进今日待办，或记到时间线。

## 5. 合并多个 X 账号

第一次同步的账号会自动绑定，避免把别人的收藏混进来。要合并其他账号，在 `yihuimind.config.ts` 里加上：

```ts
xBookmarks: {
  accounts: ['your_second_account'],
},
```

不想要这个功能，把 `modules.xBookmarks` 改成 `false`。

## 使用前请知道

- **它不是官方 API**。插件读取的是 X 网页自己使用的收藏接口，X 改版后可能失效，也可能不符合 X 的服务条款。插件做了限速，遇到限流或报错会立即停止，但不能保证账号没有风险，请自行判断是否使用。
- **数据只存在你的电脑上**。插件只向本机 `127.0.0.1` 写入，不读取、不保存你的 X 登录凭据。
- **收藏文件不会进 Git**。`.yihuimind-data/` 默认被忽略，公开 Fork 也不会带上你的收藏。需要备份时，在页面点「导出」。
- 图片显示的是 X 的原图链接，视频只保留封面和原帖入口。
- 在 X 上取消收藏，不会删除已经存下的内容。
- 只支持本机运行的 YihuiMind，部署到服务器的版本不接受插件写入。
