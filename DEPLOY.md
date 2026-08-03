# 跨局域网部署说明

当前项目已经支持两种部署方式。

## 方案一：整站部署到 Render

这是最简单的跨局域网方案，前端页面和房间号信令接口都由同一个公网服务提供。

1. 把项目推送到 GitHub 仓库。
2. 打开 Render，新建 Web Service。
3. 选择这个 GitHub 仓库。
4. Render 会读取 `render.yaml`，或手动设置：
   - Runtime：Python
   - Build Command：留空
   - Start Command：`python p2p_server.py`
5. 部署完成后，Render 会给你一个 HTTPS 地址。
6. 两名玩家都打开这个 HTTPS 地址，房主创建房间，朋友输入 4 位房间号加入。

## 方案二：前端放 GitHub Pages，信令服务器放云平台

如果你想用 GitHub Pages 托管前端，也可以：

1. 把 `index.html`、`styles.css`、`app.js`、`config.js` 放到 GitHub Pages。
2. 把 `p2p_server.py` 部署到 Render、Railway、Fly.io 或 VPS。
3. 修改 `config.js`：

```js
window.GOMOKU_SIGNAL_SERVER = "https://你的公网信令服务器地址";
```

4. 重新提交并等待 GitHub Pages 更新。

## 注意事项

- 跨局域网时，建议使用 HTTPS 地址。现代浏览器对 WebRTC 和跨域请求更友好。
- `p2p_server.py` 只负责自动交换 WebRTC 连接信息，连接成功后棋步通过 P2P DataChannel 传输。
- 某些严格 NAT 网络仍可能无法直连。如果后续要提升成功率，可以加入 TURN 服务器。
- GitHub Pages 不能运行 Python，所以不能单独依靠 GitHub Pages 完成房间号信令。
