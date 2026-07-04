# SAP Jargon Helper

选中 SAP 术语，右键快速查解释。一个基于 LLM 的 Chrome 扩展，让你在工作流里不跳出页面就搞明白黑话。

## 文档索引

| 文档 | 内容 |
|------|------|
| [docs/产品构思.md](docs/产品构思.md) | 项目定位、目标用户、功能清单、多语言模式设计 |
| [docs/技术方案.md](docs/技术方案.md) | 技术架构、数据流、LLM 调用、国际化、缓存策略 |
| [docs/开发细节.md](docs/开发细节.md) | 目录结构、模块实现、开发路线图、发布清单 |

## 项目状态

构思阶段。下一步：P0 脚手架搭建（manifest + Service Worker + Content Script）。

## 技术栈

- Chrome Extension Manifest V3
- OpenAI 兼容 API（GPT-4o-mini 等）
- Chrome i18n 国际化
- Shadow DOM 样式隔离

无构建工具，纯原生扩展，加载未打包扩展即可开发调试。
