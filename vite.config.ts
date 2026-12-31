import { defineConfig } from 'vite';

// GitHub Pages 專案站網址為 /<repo>/；請改成你的 repo 名稱。
// 遷移到 Cloudflare Pages／自訂網域時，改為 '/'。
const REPO = 'battleship-builder';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? './' : '/', // relative so the built page can be packed into one file
}));
