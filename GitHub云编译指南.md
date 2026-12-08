# Drawer Studio V3.0 — GitHub 云编译

本包为源码与构建配置，并非已经编译成功的安装程序。适用于个人非商业使用；保留 Screen Shredder 原作者许可证及原 README。

## 一次性上传（推荐 GitHub Desktop）
1. 下载并解压本包。确认项目根目录 `DrawerStudio_V3_0` 下能看到 `package.json`、`src-tauri`、`.github`（不要只上传压缩包）。
2. 安装 GitHub Desktop（https://desktop.github.com/），登录自己的 GitHub 帐号。无需安装 Node.js、Rust 或 Visual Studio。
3. 在 GitHub Desktop 点 File → Add local repository，选择上述根目录。如果提示不是 Git 仓库，点击 create a repository 并确认创建位置是该根目录，而非再套一层空文件夹。不要替换现有 README 或许可证。如果有待提交文件，全部提交（Commit to main）。
4. 点击 Publish repository；确认 Keep this code private 已勾选，发布仓库。推荐仓库名 DrawerStudio。GitHub Desktop 会包含 `.github/workflows/windows-build.yml`。
5. 在 GitHub Desktop 选择 Repository → View on GitHub，打开仓库网页。

## 每次编译
1. 仓库网页 → Actions → Build Drawer Studio for Windows → Run workflow → Run workflow。若提示 Actions 被禁用，按页面提示启用；若无 Run workflow，检查工作流是否在默认分支。不要在公开仓库发布个人文件或配置。
2. 点进此次运行。全部步骤为绿色且状态 Success 后，在页面下方 Artifacts 下载 `DrawerStudio-Windows-x64`。
3. 解压 Artifacts 的 ZIP，双击里面的 `*-setup.exe`。已附 SHA256 校验值（可用 PowerShell Get-FileHash 检查）及许可证。安装程序未配置数字签名；Windows 可能提示未知发布者，请确认来源与校验值。若系统缺少 WebView2 Runtime，安装可能需要联网。

## 失败处理
若失败，打开红色步骤，下载或复制日志（不要发送 GitHub token、密码等凭据）。源码之前未完成 Windows 编译及实机测试，因此第一次云端编译可能发现 Rust/Tauri 兼容性问题。编译成功也不等于功能全部测试通过。

## 工作流设置
- Windows Server 2025 x64、Node 22、Rust stable MSVC。
- 手动触发，不会在每次 push 自动构建。私有仓库的 Actions 额度依账户套餐而定，请留意 GitHub 计费设置。
- npm ci 使用 package-lock.json；Cargo --locked 使用 Cargo.lock；NSIS 输出当前用户安装包。
- 工作流只有 contents: read 权限，不需要额外 token、不发布公开 Release、不覆盖上游版本。
- 安装包 Artifacts 保留 14 天；请下载到本地保存。
- 所有抽屉与碎纸机功能仍是 V3.0 源码；本次仅配置构建，不改变删除逻辑或用户配置。
