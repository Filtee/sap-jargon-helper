# SAP Jargon Helper

[中文](README.zh.md) · English

Select any SAP term or acronym, right-click, and get an instant AI-powered explanation — without leaving the page.

## Installation

### 1. Load the extension

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** in the top-right corner
3. Click **Load unpacked** and select the `src/` directory of this project
4. The extension will appear in the list

### 2. Configure API

Right-click the extension icon in the Chrome toolbar → **Options**, then choose a provider:

| Provider | Description | Get Key |
|----------|-------------|---------|
| **HAI (recommended)** | SAP internal proxy, requires local HAI running | Copy API Key from HAI desktop app |
| OpenAI | Direct OpenAI access | Create key at [platform.openai.com](https://platform.openai.com) |
| Anthropic | Direct Anthropic access | Create key at [console.anthropic.com](https://console.anthropic.com) |
| DeepSeek | Cost-effective, good for Chinese/English | Create key at [platform.deepseek.com](https://platform.deepseek.com) |
| Custom | Any OpenAI-compatible endpoint | Enter Base URL and Key |

Click **Save** after entering your key.

## Usage

### Look up a term

1. Select any SAP term on any webpage (e.g. `BAdI`, `T-Code`, `GR/GI`)
2. Right-click → **Explain this SAP term**
3. A popup appears showing:
   - **Full name**: expanded acronym
   - **Explanation**: 2-3 sentence plain-language summary

### Dig deeper

Click the **More detail** button at the bottom of the popup for an extended explanation with examples and related concepts.

### Nested lookup

Select a word inside the popup's explanation text, then click the blue **Explain "xxx"** chip to open a sub-explanation panel — no need to close the current popup.

### Switch language

Click the 🌐 icon in the popup header to switch the explanation language (Chinese / English / 日本語 / Deutsch, etc.). The selection is saved as your new default.

### Drag the popup

Drag the popup by its header bar to reposition it. The position is remembered across queries.

### Change settings

Click the ⚙ icon in the popup, or right-click the extension icon → **Options**:
- Provider and API Key
- Default explanation language
- Prompt template (advanced)

### Advanced configuration

Click **Advanced** at the bottom of the Options page to expand:

| Field | Description |
|-------|-------------|
| Base URL | Override the default API endpoint, e.g. point HAI to a different port |
| Model | Override the default model, e.g. `claude-sonnet-5`, `gpt-4o` |
| Prompt template | Customize the system prompt sent to the LLM. Must contain `{term}` and `{lang}`. The optional `{context}` placeholder injects the page URL, title, and surrounding paragraph for better accuracy. Output must include `FULL:` / `NAME:` / `EXPLANATION:` lines. Click **Reset to default** to restore the original template. |
| Provider (API format) | Switch between `Hyperspace`, `OpenAI-compatible`, and `Anthropic` wire formats. Only change this if you know your endpoint uses a non-default format. |

