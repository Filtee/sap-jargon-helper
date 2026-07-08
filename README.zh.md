# SAP Jargon Helper

[English](README.md) · 中文

选中 SAP 特有的术语/缩写，右键快速查解释。一个基于 LLM 的 Chrome 扩展，让你在工作流里不跳出页面就搞明白黑话。

## 文档索引

| 文档 | 内容 |
|------|------|
| [docs/产品构思.md](docs/产品构思.md) | 项目定位、目标用户、功能清单、多语言模式设计 |
| [docs/技术方案.md](docs/技术方案.md) | 技术架构、数据流、LLM 调用、国际化、缓存策略 |
| [docs/开发细节.md](docs/开发细节.md) | 目录结构、模块实现、开发路线图、发布清单 |

## 安装与启动

### 1. 加载扩展

1. 打开 Chrome，地址栏输入 `chrome://extensions/`
2. 右上角打开**开发者模式**
3. 点击**加载已解压的扩展程序**，选择本项目的 `src/` 目录
4. 扩展出现在列表中即为成功

### 2. 配置 API

点击 Chrome 工具栏的扩展图标右键 → **选项**，选择一个 Provider：

| Provider | 说明 | 获取 Key |
|----------|------|---------|
| **HAI（推荐）** | SAP 内网代理，需本地运行 HAI | 从 HAI 桌面应用面板复制 API Key |
| OpenAI | 直连 OpenAI | [platform.openai.com](https://platform.openai.com) 创建 Key |
| Anthropic | 直连 Anthropic | [console.anthropic.com](https://console.anthropic.com) 创建 Key |
| DeepSeek | 国内直连，价格低 | [platform.deepseek.com](https://platform.deepseek.com) 创建 Key |
| Custom | 任意 OpenAI 兼容接口 | 填入 Base URL 和 Key |

填入 Key 后点**保存**。

## 使用方法

### 查询术语

1. 在任意网页选中一个 SAP 术语（如 `BAdI`、`T-Code`、`GR/GI`）
2. 右键 → **解释这个 SAP 术语**
3. 浮窗弹出，显示：
   - **全称**：缩写的完整展开
   - **解释**：2-3 句简明说明

### 追问

点浮窗底部的 **更详细** 按钮，获取包含具体示例和关联概念的深度解释。

### 嵌套查询

在浮窗的解释文字中选中某个词，点击弹出的蓝色 **解释"xxx"** 按钮，在浮窗底部展开子查询，无需离开当前浮窗。

### 切换语言

点浮窗右上角的 🌐 图标，选择解释语言（中文 / English / 日本語 / Deutsch 等），切换后自动重新查询并保存为默认语言。

### 拖动浮窗

拖动浮窗顶部标题栏可移动位置，松手后位置自动记忆，下次打开保持在同一位置。

### 修改设置

点浮窗右上角的 ⚙ 图标，或右键扩展图标 → **选项**，可修改：
- Provider 和 API Key
- 默认解释语言
- Prompt 模板（高级）

### 高级配置

在选项页底部点击**高级配置**展开，可修改以下信息：

| 字段 | 说明 |
|------|------|
| 接口地址 | 默认 API 端点 |
| 模型 | 可覆盖默认模型，例如改为 `claude-sonnet-5`、`gpt-4o` |
| Prompt 模板 | 自定义发送给 LLM 的系统提示词。必须包含 `{term}` 和 `{lang}`，可选 `{context}` 会自动注入当前页面的 URL、标题和选中词的上下文段落，有助于提升解释准确度。输出须包含 `FULL:` / `NAME:` / `EXPLANATION:` 三行。点**重置为默认**可恢复原始模板。 |
| Provider（API 格式） | 切换 `Hyperspace`、`OpenAI 兼容` 或 `Anthropic` 协议格式。一般无需修改，仅在自定义端点协议不匹配时调整。 |

