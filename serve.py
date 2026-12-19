# -*- coding: utf-8 -*-
r"""红楼人间 · 零依赖静态服务（本地预览 / Windows Server 应急托管）

用法：
    python serve.py                  # 127.0.0.1:8780（本地）
    python serve.py 80 0.0.0.0      # 绑定全网卡 80（服务器）
    set HL_SITE_ROOT=D:\wwwroot\honglou && python serve.py 80 0.0.0.0

说明：Windows 注册表常把 .js 映射为 text/plain，浏览器在严格 MIME 检查下会拒脚本；
      本脚本显式固定前端资源 MIME，并支持 .webp / .wav / .mp3 / .json / .svg。
      生产环境建议优先用宝塔 Windows 面板（IIS / Nginx）建站，此脚本仅作备选。
"""
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# Windows 的 SO_REUSEADDR 语义允许多个进程绑定同一 (addr, port)，
# 会导致旧服务抢占请求、MIME 映射错乱却无明显报错。禁用地址复用，
# 保证同一端口只有一个实例在监听。
class Server(ThreadingHTTPServer):
    allow_reuse_address = False

ROOT = os.environ.get("HL_SITE_ROOT", os.path.dirname(os.path.abspath(__file__)))

MIME = {
    ".html": "text/html; charset=utf-8",
    ".htm": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml; charset=utf-8",
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
    ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon",
    ".wav": "audio/wav", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
    ".txt": "text/plain; charset=utf-8",
}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def guess_type(self, path):
        ext = os.path.splitext(path)[1].lower()
        return MIME.get(ext) or super().guess_type(path)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        if os.environ.get("HL_QUIET") != "1":
            super().log_message(fmt, *args)


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8780
    host = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
    srv = Server((host, port), Handler)
    srv.daemon_threads = True
    print("红楼人间 · 静态服务已启动： http://%s:%d/" % (host, port), flush=True)
    print("站点根目录：%s" % ROOT, flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        srv.shutdown()


if __name__ == "__main__":
    main()
