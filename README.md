<div align="center">
<!-- <img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" /> -->
</div>

# 今日餐食

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/Peterleoo/food)

一个通过 vibecoding 持续迭代出来的每日餐食应用，支持今日餐单、自定义食谱、买菜清单、本地数据导入导出和 AI 辅助生成。

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `VITE_GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Deploy to Netlify

Click the **Deploy to Netlify** button above, or import this repository in Netlify manually.

Netlify uses [`netlify.toml`](netlify.toml):

- Build command: `npm run build`
- Publish directory: `dist`
- SPA fallback: all routes redirect to `index.html`

Optional environment variables:

- `VITE_GEMINI_API_KEY`: optional default Gemini key for private/local builds (not recommended for public deployments because Vite `VITE_*` variables are bundled into frontend JS; users can configure keys directly inside Settings).
- `VITE_SYNC_API_BASE`: Cloudflare Worker URL for anonymous cloud backups.

## 统一 AI 服务

在 Netlify 站点的环境变量中设置（Functions 运行时可用），然后重新部署：

- `AI_BASE_URL`：服务商 API 地址，例如 `https://api.example.com/v1`；如需直接使用 Responses API，可填写以 `/responses` 结尾的地址。
- `AI_MODEL`：服务商提供的模型名称。
- `AI_API_KEY`：服务商密钥，仅设置在 Netlify 服务端，不要使用 `VITE_` 前缀。

AI 功能默认在设置中启用后使用统一服务。函数是公开 HTTP 接口，部署到公开站点前需要结合实际用户体系配置访问控制及用量限制，避免第三方滥用额度。音频朗读不使用此文本模型服务。普通 `npm run dev` 不启动 Netlify Functions，本地联调需使用 Netlify CLI 的 `netlify dev` 并配置同名环境变量。
