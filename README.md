# 拾光笔记 · 模拟主页（更新至 2026-12-30）

在原有 7 篇笔记基础上新增 4 篇，共 11 篇：

- 2026-12-30 运维 · 年底给家里这台小服务器做了次体检
- 2026-12-24 随手 · 把桌底那团线重新理了一遍
- 2026-12-16 网络 · 证书自动续期失败了一次
- 2026-12-05 读书 · 重读《设计心理学》的几页

## 文件说明

- `index.html`：首页（展示最新 5 篇）
- `archive.html`：归档（全部 11 篇）
- `notes.json`：RSS / sitemap 数据源
- `note-*.html`：文章正文页，含完整的上一篇/下一篇导航
- `style.css`、`favicon.svg`、`about.html`、`404.html`：站点样式与页面
- `index.js`、`Dockerfile`、`package.json`：原仓库自带的 Node 服务文件

## 本地预览

使用仓库自带服务（需 Node.js）：

```bash
node index.js
# 默认监听 3000，订阅路径与原有配置一致
```

或任意静态服务器（需把 `/notes/<slug>` 重写到 `note-<slug>.html`，`/archive` 重写到 `archive.html`）。
