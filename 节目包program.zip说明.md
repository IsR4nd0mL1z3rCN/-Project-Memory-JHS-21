# 节目包 program.zip 说明(本地读取)

## 核心:zip 只读本地,不用传 GitHub
放映页启动时读 **index.html 同目录** 的 program.zip;大屏按 L 可随时选任意本地 zip。
GitHub 仓库里不需要放 program.zip(放了反而多一次部署)。

## 两种用法
1. **自动**:zip 改名 program.zip,和 index.html 放同一文件夹(离线 U 盘包直接这样用)
2. **手动**:放映页按 L → 文件选择器选任意 zip(在线/离线都行),立即生效并同步手机控制器

## zip 结构
program.zip
├─ scenes.json   节目单(必需,JSON 必须双引号)
└─ media/        可选媒体;src 写 'zip:media/xx.mp4'

src 三种写法:zip:media/xx.mp4(包内)/ https://…(R2 大视频)/ 相对路径

## 打包(Windows)
文件夹放好 scenes.json 和 media → 右键 → 发送到 → 压缩文件夹 → 改名 program.zip

## 浏览器要求
Chrome / Edge 80+(离线解压用浏览器自带 DecompressionStream,零外部依赖)

模板见本压缩包根目录 program-模板.zip(= 当前 16 页节目单)。
