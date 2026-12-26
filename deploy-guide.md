# Memory JHS-21 · 整体部署说明(主框架 + 报备系统)

本次部署后,站点根目录结构如下(KV 绑定之前做过了,不用重复):

```
index.html                     ← 门户导引(新首页,注意是小写)
main/
  play/index.html              ← 主舞台(大屏播这个)
  controller/index.html        ← 翻页控制器(手机)
  control/index.html           ← 调参台(滑条)
pre/
  signup/index.html            ← 节目报备(公开)
  signup/admin/index.html      ← 报备管理
functions/
  api/[[path]].js              ← 后端(API + 报备 + RTC 信令 + 调参)
```

## 第 1 步:清理旧文件

仓库里旧的 `signup.html`、`admin.html`、`Index.html` **删掉**(根目录只留新的 `index.html`)。
注意是 `Index.html`(大写 I)不是 `index.html`,两个别混。

## 第 2 步:上传新文件

- 电脑:仓库 → Add file → Upload files → 把 zip 解包后的**所有文件和文件夹**拖进去(文件夹直接拖,GitHub 会自动建目录)→ Commit
- 手机 GitHub App:先传文件夹里的 index.html;`functions/api/[[path]].js` 用 Create new file,文件名输完整路径 `functions/api/[[path]].js`(方括号原样保留)

## 第 3 步:确认 KV 绑定

Pages 项目 → 设置 → Functions → KV namespace bindings → 变量名 `SIGNUP` 已绑定(上次报备系统部署时做过)。没做的话:存储和数据库 → KV → 建命名空间 `SIGNUP-KV` → 回这里绑定。

## 第 4 步:等部署,从门户开始验收

push 后 1-2 分钟自动部署。所有页面都从门户进:`https://pageofmemory-21.pages.dev/`

### 验收清单

- [ ] 门户打开有雪花、5 张卡片;点"节目报备"直接进,其他卡片弹密码框
- [ ] 密码 `Project-20261231`(或你改过的)解锁后卡片变"已解锁"
- [ ] 主舞台:暖场两页自动循环;空格走完全场,手动页会停住等翻页;F 全屏;数字 1-5 跳章
- [ ] 主舞台悬停鼠标:右上角显示"翻页码 XXXX · 调参码 YYYY"
- [ ] 手机开控制器 → 输翻页码 → 连上 → 下一页/上一页/跳章,大屏即时响应,手机状态回显
- [ ] 调参台输调参码 → 拖"转场时长" → 大屏转场立刻变化,显示"已保存"
- [ ] 报备页 `/pre/signup/` 提交 → 管理端 `/pre/signup/admin/` 能看到、能驳回、能截止
- [ ] 主舞台刷新后调参值仍在(从服务器读回)

## 排错

| 现象 | 原因 |
|---|---|
| 控制器一直"正在连接" | 房间码输错;或 functions 没部署好,开 `/api/status` 验证 |
| `/api/rtc?code=xxxx&want=offer` 一直 found:false | 主舞台没开;或两个页面房间码不一致 |
| 大屏掉了帧 | 调参台把雪花数量降到 40 以下,或换 bg 更简单的页 |
| 门户密码改了进不去 | 只改了 ADMIN_PASS 环境变量——门户密码是另一处:`index.html` 里的 `PWD_HASH`,要换成新密码的 SHA-256(文件内有生成方法注释) |
| 视频页没声音 | 浏览器限制,大屏上随便点一下/按个键就开了(自动尝试解静音) |

## 改密码要动两个地方

1. `index.html` 的 `PWD_HASH`(门户门禁,SHA-256)
2. Pages 环境变量 `ADMIN_PASS`(报备管理端 + 调参保存,明文)

两处都改才一致。

## 已知限制(v1,够用但记住)

- 控制器/调参台刷新后,若连不上就再点一次"连接";还不行主舞台也刷新一下(信令通道会自动重建)
- 门禁是前端校验,防君子不防懂技术的;真有保密需求再上真登录
- 一场晚会建议开始前把主舞台、控制器、调参台三端都打开联测 5 分钟
