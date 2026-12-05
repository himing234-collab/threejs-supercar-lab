# v15 GitHub Pages 发布方案

**对外展示版本：v15-reel。v16-running-horse 仍在修正，不进入本次 Pages 发布。**

目标地址：`https://himing234-collab.github.io/threejs-supercar-lab/`（仅在成功部署后有效）

## 已配置

- 手动触发工作流：`.github/workflows/pages-v15.yml`。
- 构建目录：`versions/v15-reel`。
- Vite 构建 base：`/threejs-supercar-lab/`。
- v15 车辆 GLB、AO 贴图和 Draco 加载路径已改为使用 `import.meta.env.BASE_URL`。
- 构建使用 npm 锁文件：`npm ci`。
- 缺少必要的已授权运行素材时工作流会停止，避免将空白/无法加载的 3D 作品标为已上线。
- **当前还没有完成部署，也没有实际的在线运行验收。**

## 为什么暂时不能直接上线

以前的归档因为版权与来源审核，未把 Ferrari GLB、AO PNG、Draco 解码器等二进制资源放入公开仓库。GitHub Actions 的运行器不访问你 Windows 电脑上的本地文件，因此它也无法自动找到这些素材。**不要为了跑通发布而盲目上传许可不明的模型。**

## 上线前核对清单

1. 确认运行时模型及其衍生贴图允许面向公众发布，或将其替换为可公开展示的自有/授权模型。
2. 从官方发行版引入合规的 Draco 解码器，并保留必要的 Apache-2.0 许可与声明。
3. 确认其他网络加载项（例如 HDR、图像、纹理）具有可公开使用的许可，并在实际测试中检查 404。
4. 将审核通过的必要素材以受控方式加入部署构建输入。请注意源码仓库的 `.gitignore` 可能会排除这些格式；需明确决定公开存储或采用受控部署方案。
5. 打开仓库 Settings → Pages，在 **Build and deployment → Source** 选择 **GitHub Actions**。
6. 在 Actions 里选择 **Publish v15 showcase to GitHub Pages** → **Run workflow**。
7. 只在 Actions 运行成功、访问页面看到实际车辆且所有浏览器加载与交互检查通过后，才将网站链接标注为“在线演示”。

## 本地预览

在拥有授权完整素材的 v15 源码目录：

```powershell
cd versions/v15-reel
npm ci
npm run build -- --base=/threejs-supercar-lab/
npm run dev
```

`npm run dev` 的开发环境与 GitHub Pages 的子路径有区别；务必以成功部署后的网站做最终验收。

官方指南：
- https://vite.dev/guide/static-deploy.html
- https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site
