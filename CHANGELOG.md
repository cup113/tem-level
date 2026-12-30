# Changelog

本项目的所有重要变更都记录在此文件。
格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.2.0] - 2026-12-30

### 新增

- 合并 ECDICT 的 CET4/CET6 标签（MIT 子集）与 TEM4/TEM8，词库共 13,129 条；
  徽标优先级为 CET4 › CET6 › TEM4 › TEM8，卡片保留“另属”全部归属。
- 新增只读 MCP 端点 `/mcp`：`lookup_word` 与 `lookup_words`（1–50 个词），返回
  membership-first JSON；现代和旧版客户端均返回单个 `application/json`。
- MCP 服务端与工具增加图标、`title`、`description`、`websiteUrl`，支持
  `MCP_PUBLIC_URL`/`ORIGIN` 指定公开地址。
- 新增 Umami 脚本与 `lookup_completed`、`lookup_failed`、`example_clicked`、
  `definition_toggled` 事件；不发送查询词、释义或词频。
- 新增多尺寸 `favicon.ico` 与 `favicon.svg`。
- 新增 Vitest 测试（61 项）与客户端产物校验。

### 变更

- 前端重构为 SvelteKit 3 + Svelte 5 + TypeScript + Vite 8 + Tailwind CSS 4，
  使用 `@sveltejs/adapter-node`；浏览器只调用 `/api/lookup`，词库仅留在服务端。
- 查询中按钮保持“查询”文字，改用背景呼吸表示加载，按钮与输入框宽度不再跳变。
- 未收录不再显示“TEM8+”，改为“未收录”（仍展示 COCA 词频）。
- TEM 解析修正空格/全角逗号异体拼写、括号可选拼写与无括号读音行；词表为
  12,740 条（TEM4 8,740 / TEM8 4,000）。
- Docker 镜像改为 Node 24 多阶段构建，以 `node` 用户运行；默认监听 3000，
  运行时 `PORT` 可覆盖；compose 映射 8080→3000。
- GitHub Actions 在 `main` 推送与 `v*` 标签时运行测试、类型检查、构建，并推送
  GHCR 镜像（`latest`、分支、`sha-xxxx`、语义化版本）。
- README、NOTICE 与 sources 文档更新，记录词表来源、许可、部署与 MCP 用法。

### 修复

- 镜像健康检查跟随运行时 `PORT` 访问 `/healthz`，修复 Coolify 注入 `PORT=80`
  时容器显示 Degraded 的问题。
- `/favicon.ico` 不再返回 404。

## [0.1.0] - 2026-10-30

### 新增

- 初始版本：静态 TEM4/TEM8 词级查询页、中文释义、COCA 词频与 Docker 镜像。
